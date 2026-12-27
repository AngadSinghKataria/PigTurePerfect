import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, RotateCcw, Upload, Eye } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { BeforeAfterSlider } from '@/components/ui/BeforeAfterSlider';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import {
  computeHistogram,
  createDefaultCameraRawParams,
  processCameraRaw,
  type CameraRawParams,
  type CurvePoint,
  type HslBandKey,
} from '@/lib/engines/colorRaw';
import { BUILTIN_LUTS, parseCubeLUT, type CubeLUT3D } from '@/lib/engines/lut3d';

type PanelTab = 'basic' | 'curves' | 'hsl' | 'mixer' | 'luts';
type CurveChannel = 'rgb' | 'r' | 'g' | 'b';

const HSL_BANDS: Array<{ key: HslBandKey; label: string; color: string }> = [
  { key: 'reds', label: 'Reds', color: '#EF4444' },
  { key: 'oranges', label: 'Oranges', color: '#F97316' },
  { key: 'yellows', label: 'Yellows', color: '#EAB308' },
  { key: 'greens', label: 'Greens', color: '#22C55E' },
  { key: 'aquas', label: 'Aquas', color: '#06B6D4' },
  { key: 'blues', label: 'Blues', color: '#3B82F6' },
  { key: 'purples', label: 'Purples', color: '#A855F7' },
  { key: 'magentas', label: 'Magentas', color: '#EC4899' },
];

export const ColorCameraRawTool: React.FC = () => {
  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [previewSrc, setPreviewSrc] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('graded.png');
  const [params, setParams] = useState<CameraRawParams>(() => createDefaultCameraRawParams());
  const [tab, setTab] = useState<PanelTab>('basic');
  const [curveChannel, setCurveChannel] = useState<CurveChannel>('rgb');
  const [activeHslBand, setActiveHslBand] = useState<HslBandKey>('reds');
  const [selectedLutId, setSelectedLutId] = useState<string>('none');
  const [customLut, setCustomLut] = useState<CubeLUT3D | null>(null);
  const [lutError, setLutError] = useState<string | null>(null);
  const [splitCompare, setSplitCompare] = useState(false);

  const [beforeUrl, setBeforeUrl] = useState('');
  const [afterUrl, setAfterUrl] = useState('');
  const histCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragPtIdxRef = useRef<number | null>(null);

  const activeLut = useMemo(() => {
    if (selectedLutId === 'custom' && customLut) return customLut;
    if (selectedLutId === 'none') return null;
    const found = BUILTIN_LUTS.find((l) => l.id === selectedLutId);
    return found ? found.build() : null;
  }, [selectedLutId, customLut]);

  const loadSource = useCallback((c: HTMLCanvasElement, name: string) => {
    setSrcCanvas(c);
    setFileName(name);
    // Keep snappy working preview at max 760px while exporting from untouched full-res srcCanvas
    const scale = Math.min(1, 760 / Math.max(c.width, c.height));
    const pv = document.createElement('canvas');
    pv.width = Math.max(1, Math.round(c.width * scale));
    pv.height = Math.max(1, Math.round(c.height * scale));
    pv.getContext('2d')!.drawImage(c, 0, 0, pv.width, pv.height);
    setPreviewSrc(pv);
    setBeforeUrl(pv.toDataURL('image/png'));
    setParams(createDefaultCameraRawParams());
    setSelectedLutId('none');
  }, []);

  usePendingImage((c, name) => loadSource(c, name));

  useEffect(() => {
    if (!previewSrc) return;
    const timer = setTimeout(() => {
      const bmp = canvasToBitmap(previewSrc);
      const graded = processCameraRaw(bmp, params, activeLut);
      const outC = bitmapToCanvas(graded);
      setAfterUrl(outC.toDataURL('image/png'));

      // Draw live RGB Histogram
      const hc = histCanvasRef.current;
      if (hc) {
        const hist = computeHistogram(graded);
        const hctx = hc.getContext('2d')!;
        hctx.clearRect(0, 0, hc.width, hc.height);
        hctx.fillStyle = '#2B1610';
        hctx.fillRect(0, 0, hc.width, hc.height);
        const drawCh = (arr: Uint32Array, color: string) => {
          hctx.fillStyle = color;
          for (let i = 0; i < 256; i++) {
            const h = (arr[i] / hist.maxCount) * hc.height;
            hctx.fillRect((i / 255) * hc.width, hc.height - h, hc.width / 256 + 0.6, h);
          }
        };
        hctx.globalCompositeOperation = 'screen';
        drawCh(hist.r, 'rgba(255, 84, 112, 0.75)');
        drawCh(hist.g, 'rgba(87, 204, 153, 0.75)');
        drawCh(hist.b, 'rgba(56, 189, 248, 0.75)');
        hctx.globalCompositeOperation = 'source-over';
      }
    }, 35);
    return () => clearTimeout(timer);
  }, [previewSrc, params, activeLut]);

  const updateParam = <K extends keyof CameraRawParams>(key: K, val: CameraRawParams[K]) => {
    setParams((prev) => ({ ...prev, [key]: val }));
  };

  const handleCubeUpload = async (file: File) => {
    setLutError(null);
    try {
      const txt = await file.text();
      const parsed = parseCubeLUT(txt);
      setCustomLut(parsed);
      setSelectedLutId('custom');
    } catch (e) {
      setLutError(e instanceof Error ? e.message : 'Could not parse .cube file');
    }
  };

  const handleExport = async () => {
    if (!srcCanvas) return;
    const bmp = canvasToBitmap(srcCanvas);
    const graded = processCameraRaw(bmp, params, activeLut);
    const full = bitmapToCanvas(graded);
    const blob = await canvasToBlob(full, 'image/png');
    downloadBlob(blob, `${fileName.replace(/\.[^.]+$/, '')}-graded.png`);
  };

  // Interactive Tone Curve SVG helpers
  const curCurvePoints = params.curves[curveChannel];
  const setCurCurvePoints = (nextPts: CurvePoint[]) => {
    setParams((prev) => ({
      ...prev,
      curves: { ...prev.curves, [curveChannel]: nextPts },
    }));
  };

  if (!srcCanvas) {
    return (
      <ImageDropzone
        onImageLoaded={loadSource}
        samplePreset="sunset-raw"
        sampleLabel="Try Sunset Photo Sample"
      />
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Right/Top Preview + Live Histogram */}
      <div className="space-y-4 lg:col-span-7">
        <div className="comic-card bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="font-display text-sm font-extrabold">
              Live Glow-Up Preview {activeLut ? `• Look: ${activeLut.title}` : ''}
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSplitCompare((v) => !v)}
                className={`comic-btn px-3 py-1 text-xs ${splitCompare ? 'comic-btn-sky' : 'comic-btn-white'}`}
              >
                <Eye className="h-3.5 w-3.5" /> Before/After Split
              </button>
              <button
                type="button"
                onClick={() => {
                  setParams(createDefaultCameraRawParams());
                  setSelectedLutId('none');
                }}
                className="comic-btn comic-btn-white px-3 py-1 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset All
              </button>
              <button type="button" onClick={() => setSrcCanvas(null)} className="comic-btn comic-btn-white px-2.5 py-1 text-xs">
                New Pic
              </button>
            </div>
          </div>

          {splitCompare && beforeUrl && afterUrl ? (
            <BeforeAfterSlider beforeUrl={beforeUrl} afterUrl={afterUrl} beforeLabel="Before" afterLabel="Glow-Up" />
          ) : (
            <div className="checkerboard-bg flex min-h-[340px] items-center justify-center rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
              {afterUrl && (
                <img src={afterUrl} alt="Graded preview" className="max-h-[460px] max-w-full rounded-lg object-contain" />
              )}
            </div>
          )}
        </div>

        {/* Live RGB Histogram */}
        <div className="comic-card-pink p-3.5">
          <div className="mb-1.5 flex items-center justify-between text-xs font-extrabold">
            <span>Live Light &amp; Color Graph (Histogram)</span>
            <span className="text-[#5C3629]">Full Size: {srcCanvas.width} × {srcCanvas.height}px</span>
          </div>
          <canvas ref={histCanvasRef} width={512} height={82} className="w-full rounded-xl border-2 border-[#3B1F16]" />
        </div>
      </div>

      {/* Controls Panel */}
      <div className="comic-card flex flex-col gap-4 bg-white p-5 lg:col-span-5">
        {/* Panel Tabs */}
        <div className="grid grid-cols-5 gap-1">
          {(
            [
              ['basic', 'Glow-Up'],
              ['curves', 'Curves'],
              ['hsl', 'Colors'],
              ['mixer', 'Mixer'],
              ['luts', 'Looks'],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-xl border-2 border-[#3B1F16] py-1.5 font-display text-xs font-extrabold ${
                tab === id ? 'bg-[#FFD23F] shadow-[2px_2px_0_#3B1F16]' : 'bg-[#FFF9F2]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {/* Tab 1: Basic Parametric RAW */}
        {tab === 'basic' && (
          <div className="max-h-[450px] space-y-2.5 overflow-y-auto pr-1">
            {(
              [
                ['exposure', 'Brightness (Exposure)', -2.5, 2.5, 0.05],
                ['contrast', 'Contrast (Punch)', -100, 100, 1],
                ['highlights', 'Bright Spots (Highlights)', -100, 100, 1],
                ['shadows', 'Dark Areas (Shadows)', -100, 100, 1],
                ['whites', 'Brightest Whites', -100, 100, 1],
                ['blacks', 'Deepest Blacks', -100, 100, 1],
                ['temperature', 'Warmth (Cool ↔ Warm)', -100, 100, 1],
                ['tint', 'Color Tint (Green ↔ Pink)', -100, 100, 1],
                ['vibrance', 'Color Pop (Vibrance)', -100, 100, 1],
                ['saturation', 'Color Strength (Saturation)', -100, 100, 1],
                ['clarity', 'Crisp Details (Clarity)', 0, 100, 1],
                ['sharpen', 'Sharpen', 0, 100, 1],
                ['denoise', 'Smooth Grain (Denoise)', 0, 100, 1],
                ['vignette', 'Edge Shadow (Vignette)', -100, 100, 1],
                ['grain', 'Retro Film Grain', 0, 100, 1],
              ] as const
            ).map(([key, label, min, max, step]) => (
              <div key={key}>
                <div className="flex justify-between text-xs font-extrabold">
                  <span>{label}</span>
                  <span>{params[key]}</span>
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={params[key]}
                  onChange={(e) => updateParam(key, Number(e.target.value))}
                  className="pig-slider"
                />
              </div>
            ))}
          </div>
        )}

        {/* Tab 2: Tone Curves + Levels */}
        {tab === 'curves' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {(['rgb', 'r', 'g', 'b'] as CurveChannel[]).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setCurveChannel(ch)}
                    className={`rounded-lg border-2 border-[#3B1F16] px-2.5 py-1 text-xs font-extrabold uppercase ${
                      curveChannel === ch ? 'bg-[#FFB8D9]' : 'bg-white'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setCurCurvePoints([{ x: 0, y: 0 }, { x: 255, y: 255 }])}
                className="text-xs font-bold underline text-[#FF5470]"
              >
                Reset Curve
              </button>
            </div>

            <svg
              viewBox="0 0 255 255"
              className="w-full cursor-crosshair rounded-2xl border-[2.5px] border-[#3B1F16] bg-[#2B1610]"
              onPointerDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Math.max(0, Math.min(255, Math.round(((e.clientX - rect.left) / rect.width) * 255)));
                const y = Math.max(0, Math.min(255, Math.round(255 - ((e.clientY - rect.top) / rect.height) * 255)));
                const hit = curCurvePoints.findIndex((p) => Math.hypot(p.x - x, p.y - y) < 18);
                if (hit >= 0) {
                  dragPtIdxRef.current = hit;
                } else {
                  const next = [...curCurvePoints, { x, y }].sort((a, b) => a.x - b.x);
                  setCurCurvePoints(next);
                  dragPtIdxRef.current = next.findIndex((p) => p.x === x && p.y === y);
                }
              }}
              onPointerMove={(e) => {
                const idx = dragPtIdxRef.current;
                if (idx === null) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Math.max(0, Math.min(255, Math.round(((e.clientX - rect.left) / rect.width) * 255)));
                const y = Math.max(0, Math.min(255, Math.round(255 - ((e.clientY - rect.top) / rect.height) * 255)));
                const next = [...curCurvePoints];
                next[idx] = { x: idx === 0 ? 0 : idx === next.length - 1 ? 255 : x, y };
                setCurCurvePoints(next.sort((a, b) => a.x - b.x));
              }}
              onPointerUp={() => {
                dragPtIdxRef.current = null;
              }}
            >
              {/* Grid */}
              {[64, 128, 192].map((g) => (
                <g key={g} stroke="rgba(255,255,255,0.18)" strokeWidth="1">
                  <line x1={g} y1={0} x2={g} y2={255} />
                  <line x1={0} y1={g} x2={255} y2={g} />
                </g>
              ))}
              <line x1="0" y1="255" x2="255" y2="0" stroke="rgba(255,255,255,0.28)" strokeDasharray="4 4" />
              <polyline
                fill="none"
                stroke={curveChannel === 'r' ? '#FF5470' : curveChannel === 'g' ? '#57CC99' : curveChannel === 'b' ? '#38BDF8' : '#FFD23F'}
                strokeWidth="3"
                points={curCurvePoints.map((p) => `${p.x},${255 - p.y}`).join(' ')}
              />
              {curCurvePoints.map((p, idx) => (
                <circle
                  key={`${idx}-${p.x}`}
                  cx={p.x}
                  cy={255 - p.y}
                  r={7}
                  fill="#FFF9F2"
                  stroke="#3B1F16"
                  strokeWidth="2.5"
                />
              ))}
            </svg>

            {/* Levels */}
            <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
              <p className="font-display text-xs font-extrabold">Light Levels (Shadows / Midtones / Highlights)</p>
              <div>
                <label className="text-xs font-bold">Darkest Shadow: {params.levelsInBlack}</label>
                <input type="range" min={0} max={200} value={params.levelsInBlack} onChange={(e) => updateParam('levelsInBlack', Number(e.target.value))} className="pig-slider" />
              </div>
              <div>
                <label className="text-xs font-bold">Midtone Brightness: {params.levelsGamma.toFixed(2)}</label>
                <input type="range" min={0.3} max={2.5} step={0.05} value={params.levelsGamma} onChange={(e) => updateParam('levelsGamma', Number(e.target.value))} className="pig-slider" />
              </div>
              <div>
                <label className="text-xs font-bold">Brightest White: {params.levelsInWhite}</label>
                <input type="range" min={55} max={255} value={params.levelsInWhite} onChange={(e) => updateParam('levelsInWhite', Number(e.target.value))} className="pig-slider" />
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: 8-Range HSL */}
        {tab === 'hsl' && (
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-1.5">
              {HSL_BANDS.map((b) => (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => setActiveHslBand(b.key)}
                  className={`flex items-center justify-center gap-1 rounded-xl border-2 border-[#3B1F16] py-1.5 text-[11px] font-extrabold ${
                    activeHslBand === b.key ? 'bg-[#FFD23F]' : 'bg-white'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-full border border-[#3B1F16]" style={{ backgroundColor: b.color }} />
                  {b.label}
                </button>
              ))}
            </div>
            {(['hue', 'sat', 'lum'] as const).map((field) => (
              <div key={field}>
                <div className="flex justify-between text-xs font-extrabold capitalize">
                  <span>{activeHslBand} {field === 'hue' ? 'Color Shift (Hue)' : field === 'sat' ? 'Color Pop (Sat)' : 'Brightness (Lum)'}</span>
                  <span>{params.hsl[activeHslBand][field]}</span>
                </div>
                <input
                  type="range"
                  min={field === 'hue' ? -90 : -100}
                  max={field === 'hue' ? 90 : 100}
                  value={params.hsl[activeHslBand][field]}
                  onChange={(e) =>
                    setParams((prev) => ({
                      ...prev,
                      hsl: {
                        ...prev.hsl,
                        [activeHslBand]: { ...prev.hsl[activeHslBand], [field]: Number(e.target.value) },
                      },
                    }))
                  }
                  className="pig-slider"
                />
              </div>
            ))}
          </div>
        )}

        {/* Tab 4: Channel Mixer */}
        {tab === 'mixer' && (
          <div className="space-y-3">
            {(
              [
                ['Output Red', ['rr', 'rg', 'rb'] as const],
                ['Output Green', ['gr', 'gg', 'gb'] as const],
                ['Output Blue', ['br', 'bg', 'bb'] as const],
              ] as const
            ).map(([title, keys]) => (
              <div key={title} className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
                <p className="mb-1.5 font-display text-xs font-extrabold">{title}</p>
                <div className="grid grid-cols-3 gap-2">
                  {keys.map((k) => (
                    <div key={k}>
                      <label className="text-[10px] font-extrabold uppercase">{k}: {Math.round(params.channelMixer[k] * 100)}%</label>
                      <input
                        type="range"
                        min={-1}
                        max={2}
                        step={0.05}
                        value={params.channelMixer[k]}
                        onChange={(e) =>
                          setParams((prev) => ({
                            ...prev,
                            channelMixer: { ...prev.channelMixer, [k]: Number(e.target.value) },
                          }))
                        }
                        className="pig-slider"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Tab 5: .cube 3D LUTs */}
        {tab === 'luts' && (
          <div className="space-y-3">
            <label className="comic-btn comic-btn-sky w-full cursor-pointer py-2 text-xs">
              <Upload className="h-4 w-4" /> Upload Custom .cube Filter (3D LUT)
              <input
                type="file"
                accept=".cube,.CUBE"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleCubeUpload(f);
                  e.target.value = '';
                }}
              />
            </label>
            {lutError && <p className="text-xs font-bold text-red-700">{lutError}</p>}

            <div>
              <label className="text-xs font-extrabold">Filter Strength: {Math.round(params.lutIntensity * 100)}%</label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={params.lutIntensity}
                onChange={(e) => updateParam('lutIntensity', Number(e.target.value))}
                className="pig-slider"
              />
            </div>

            <div className="grid max-h-[300px] grid-cols-2 gap-2 overflow-y-auto pr-1">
              {customLut && (
                <button
                  type="button"
                  onClick={() => setSelectedLutId('custom')}
                  className={`col-span-2 rounded-xl border-2 border-[#3B1F16] p-2 text-left text-xs font-extrabold ${
                    selectedLutId === 'custom' ? 'bg-[#FFD23F]' : 'bg-[#FFF0F6]'
                  }`}
                >
                  Custom Filter: {customLut.title}
                </button>
              )}
              {BUILTIN_LUTS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSelectedLutId(preset.id)}
                  className={`flex items-center gap-2 rounded-xl border-2 border-[#3B1F16] p-2 text-left transition-all ${
                    selectedLutId === preset.id ? 'bg-[#FFB8D9] shadow-[2px_2px_0_#3B1F16]' : 'bg-[#FFF9F2]'
                  }`}
                >
                  <span
                    className="h-7 w-7 shrink-0 rounded-lg border-2 border-[#3B1F16]"
                    style={{ background: `linear-gradient(135deg, ${preset.swatch[0]}, ${preset.swatch[1]})` }}
                  />
                  <div className="min-w-0">
                    <p className="truncate font-display text-[11px] font-extrabold">{preset.name}</p>
                    <p className="text-[10px] font-bold text-[#6B4436]">{preset.category}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <button type="button" onClick={handleExport} className="comic-btn comic-btn-primary mt-auto w-full py-2.5 text-sm">
          <Download className="h-4 w-4" /> Save Full-Quality PNG
        </button>
      </div>
    </div>
  );
};
