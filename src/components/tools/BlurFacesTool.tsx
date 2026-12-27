import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ScanFace, ShieldCheck, Trash2, Square, Circle } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob } from '@/lib/download';
import {
  detectFacesClientSide,
  renderRedactedCanvas,
  type PrivacyRegion,
  type RedactionStyle,
} from '@/lib/engines/faceDetection';

export const BlurFacesTool: React.FC = () => {
  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('redacted.png');
  const [regions, setRegions] = useState<PrivacyRegion[]>([]);
  const [style, setStyle] = useState<RedactionStyle>('blur');
  const [intensity, setIntensity] = useState(18);
  const [drawShape, setDrawShape] = useState<'ellipse' | 'rect'>('ellipse');
  const [detecting, setDetecting] = useState(false);
  const [status, setStatus] = useState('Click Auto-Find Faces or drag right over any face or license plate to hide it!');

  const viewRef = useRef<HTMLCanvasElement>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [draftBox, setDraftBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const loadSource = useCallback((c: HTMLCanvasElement, name: string) => {
    setSrcCanvas(c);
    setFileName(name);
    setRegions([]);
    setStatus('Loaded safely on your device! Click Auto-Find Faces or drag boxes over anything to hide.');
  }, []);

  usePendingImage((c, name) => loadSource(c, name));

  const runAutoDetect = async () => {
    if (!srcCanvas) return;
    setDetecting(true);
    try {
      const res = await detectFacesClientSide(srcCanvas, setStatus);
      setRegions((prev) => [
        ...prev.filter((r) => r.source === 'manual'),
        ...res.regions,
      ]);
    } finally {
      setDetecting(false);
    }
  };

  useEffect(() => {
    const view = viewRef.current;
    if (!srcCanvas || !view) return;
    const redacted = renderRedactedCanvas(srcCanvas, regions, style, intensity);
    view.width = redacted.width;
    view.height = redacted.height;
    const ctx = view.getContext('2d')!;
    ctx.drawImage(redacted, 0, 0);

    // Draw interactive dashed outlines for all regions (click to toggle)
    regions.forEach((r, idx) => {
      ctx.save();
      ctx.strokeStyle = r.enabled ? '#FFD23F' : '#94A3B8';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      if (r.shape === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeRect(r.x, r.y, r.w, r.h);
      }
      ctx.setLineDash([]);
      ctx.fillStyle = r.enabled ? '#FF5470' : '#475569';
      ctx.fillRect(r.x, Math.max(0, r.y - 22), 78, 22);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 12px Fredoka, sans-serif';
      ctx.fillText(`#${idx + 1} ${r.enabled ? 'ON' : 'OFF'}`, r.x + 6, Math.max(15, r.y - 7));
      ctx.restore();
    });

    if (draftBox) {
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 3;
      ctx.strokeRect(draftBox.x, draftBox.y, draftBox.w, draftBox.h);
    }
  }, [srcCanvas, regions, style, intensity, draftBox]);

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left) / rect.width) * e.currentTarget.width),
      y: Math.round(((e.clientY - rect.top) / rect.height) * e.currentTarget.height),
    };
  };

  const handleExport = async () => {
    if (!srcCanvas) return;
    const clean = renderRedactedCanvas(srcCanvas, regions, style, intensity);
    const blob = await canvasToBlob(clean, 'image/png');
    downloadBlob(blob, `${fileName.replace(/\.[^.]+$/, '')}-privacy-clean.png`);
  };

  if (!srcCanvas) {
    return (
      <ImageDropzone
        onImageLoaded={loadSource}
        samplePreset="group-portrait"
        sampleLabel="Try 3-Person Group Photo Sample"
      />
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="comic-card space-y-4 bg-white p-5 lg:col-span-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold">Hide Faces &amp; Privacy</h2>
          <button type="button" onClick={() => setSrcCanvas(null)} className="comic-btn comic-btn-white px-2.5 py-1 text-xs">
            New Pic
          </button>
        </div>

        <button type="button" onClick={runAutoDetect} disabled={detecting} className="comic-btn comic-btn-primary w-full py-2.5 text-sm">
          <ScanFace className="h-4 w-4" />
          {detecting ? 'Finding Faces on Your Device...' : 'Auto-Find Faces'}
        </button>

        {/* Privacy Style Picker */}
        <div>
          <label className="mb-1.5 block font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Cover Style
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['blur', 'Smooth Blur'],
                ['pixelate', 'Pixel Blocks'],
                ['censor-black', 'Black Bar'],
                ['censor-pink', 'Pink Oink Bar'],
                ['pig-snout', 'Pig Face Sticker'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStyle(k)}
                className={`comic-btn py-2 text-xs ${k === 'pig-snout' ? 'col-span-2' : ''} ${
                  style === k ? 'comic-btn-yellow' : 'comic-btn-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {(style === 'blur' || style === 'pixelate') && (
          <div>
            <label className="text-xs font-extrabold">
              {style === 'blur' ? 'Blur Strength' : 'Pixel Block Size'}: {intensity}px
            </label>
            <input type="range" min={6} max={42} value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} className="pig-slider mt-1" />
          </div>
        )}

        <div>
          <label className="mb-1 block font-display text-xs font-extrabold uppercase text-[#FF5470]">
            Draw Cover Shape
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setDrawShape('ellipse')} className={`comic-btn py-1.5 text-xs ${drawShape === 'ellipse' ? 'comic-btn-pink' : 'comic-btn-white'}`}>
              <Circle className="h-3.5 w-3.5" /> Oval
            </button>
            <button type="button" onClick={() => setDrawShape('rect')} className={`comic-btn py-1.5 text-xs ${drawShape === 'rect' ? 'comic-btn-pink' : 'comic-btn-white'}`}>
              <Square className="h-3.5 w-3.5" /> Box
            </button>
          </div>
        </div>

        {/* Regions List */}
        {regions.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-extrabold">
              <span>Covered Spots ({regions.length})</span>
              <button type="button" onClick={() => setRegions([])} className="underline text-[#FF5470]">
                Clear All
              </button>
            </div>
            <div className="max-h-36 space-y-1 overflow-y-auto">
              {regions.map((r, i) => (
                <div key={r.id} className="flex items-center justify-between rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] px-2.5 py-1.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() =>
                      setRegions((prev) => prev.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x)))
                    }
                    className="flex items-center gap-2"
                  >
                    <span className={`inline-block h-3 w-3 rounded-full border border-[#3B1F16] ${r.enabled ? 'bg-[#57CC99]' : 'bg-gray-300'}`} />
                    Spot #{i + 1} ({r.source === 'auto' ? 'found' : 'drawn'})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegions((prev) => prev.filter((x) => x.id !== r.id))}
                    aria-label="Delete spot"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#FF5470]" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 rounded-xl border-2 border-[#3B1F16] bg-[#DCFCE7] p-2.5 text-xs font-extrabold text-[#14532D]">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          Removes hidden photo info (location &amp; camera details) automatically
        </div>

        <button type="button" onClick={handleExport} className="comic-btn comic-btn-green w-full py-2.5 text-sm">
          <Download className="h-4 w-4" /> Save Privacy-Safe PNG
        </button>
      </div>

      {/* Interactive Canvas */}
      <div className="comic-card bg-white p-4 lg:col-span-8">
        <div className="mb-3 rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-2 text-xs font-bold">
          {status}
        </div>
        <div className="checkerboard-bg flex items-center justify-center rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
          <canvas
            ref={viewRef}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              dragStartRef.current = getPt(e);
            }}
            onPointerMove={(e) => {
              if (!dragStartRef.current) return;
              const p = getPt(e);
              setDraftBox({
                x: Math.min(dragStartRef.current.x, p.x),
                y: Math.min(dragStartRef.current.y, p.y),
                w: Math.abs(p.x - dragStartRef.current.x),
                h: Math.abs(p.y - dragStartRef.current.y),
              });
            }}
            onPointerUp={(e) => {
              if (!dragStartRef.current) return;
              const end = getPt(e);
              const w = Math.abs(end.x - dragStartRef.current.x);
              const h = Math.abs(end.y - dragStartRef.current.y);
              if (w < 10 && h < 10) {
                // Click inside an existing region toggles it!
                setRegions((prev) =>
                  prev.map((r) =>
                    end.x >= r.x && end.x <= r.x + r.w && end.y >= r.y && end.y <= r.y + r.h
                      ? { ...r, enabled: !r.enabled }
                      : r
                  )
                );
              } else {
                setRegions((prev) => [
                  ...prev,
                  {
                    id: `manual-${Date.now()}`,
                    x: Math.min(dragStartRef.current!.x, end.x),
                    y: Math.min(dragStartRef.current!.y, end.y),
                    w,
                    h,
                    shape: drawShape,
                    enabled: true,
                    source: 'manual',
                  },
                ]);
              }
              dragStartRef.current = null;
              setDraftBox(null);
            }}
            className="max-h-[500px] max-w-full cursor-crosshair touch-none rounded-lg"
          />
        </div>
      </div>
    </div>
  );
};
