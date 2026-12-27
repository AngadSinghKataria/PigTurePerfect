import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileArchive,
  Gauge,
  Layers,
  Link2,
  Link2Off,
  Loader2,
  Save,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import { bytesToBlob, downloadBlob, formatBytes } from '@/lib/download';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  PRO_EXPORT_FORMATS,
  TARGET_SIZE_PRESETS_KB,
  type ProExportBuildResult,
  type ProExportFormat,
} from '@/lib/studio/io/targetSizeExport';

interface ProExportModalProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

type PreviewZoom = 'fit' | 0.5 | 1 | 2;

export const ProExportModal: React.FC<ProExportModalProps> = ({ engine, snap }) => {
  const isOpen = snap.proExportModalOpen;
  const [format, setFormat] = useState<ProExportFormat>('png');
  const [scalePreset, setScalePreset] = useState<'0.5' | '1' | '2' | 'custom'>('1');
  const [outW, setOutW] = useState(snap.doc.width);
  const [outH, setOutH] = useState(snap.doc.height);
  const [lockAspect, setLockAspect] = useState(true);
  const [quality, setQuality] = useState(90); // 10..100 for JPEG/WebP
  const [pngColors, setPngColors] = useState(0); // 0 = lossless, 16..256 = quantized
  const [fitUnderSize, setFitUnderSize] = useState(false);
  const [targetSizeKb, setTargetSizeKb] = useState(200);
  const [matteColor, setMatteColor] = useState('#FFFFFF');
  const [previewZoom, setPreviewZoom] = useState<PreviewZoom>('fit');

  const [building, setBuilding] = useState(false);
  const [result, setResult] = useState<ProExportBuildResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fallbackPreviewUrl, setFallbackPreviewUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [legacyJsonBytes, setLegacyJsonBytes] = useState<number | null>(null);

  const buildSeqRef = useRef(0);
  const previewUrlRef = useRef<string | null>(null);

  const formatMeta = useMemo(
    () => PRO_EXPORT_FORMATS.find((f) => f.id === format) ?? PRO_EXPORT_FORMATS[0],
    [format]
  );

  // Sync defaults cleanly whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setFormat(snap.proExportInitialFormat || 'png');
    setScalePreset('1');
    setOutW(snap.doc.width);
    setOutH(snap.doc.height);
    setPreviewZoom('fit');
    setErrorMsg(null);
    setLegacyJsonBytes(null);
    try {
      const comp = engine.renderFullResCompositeCanvas();
      setFallbackPreviewUrl(comp.toDataURL('image/png'));
    } catch {
      setFallbackPreviewUrl(null);
    }
  }, [isOpen, snap.proExportInitialFormat, snap.doc.width, snap.doc.height, engine]);

  // Clean up object URL on unmount or close
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  // Recompute live export preview & exact byte size whenever options change
  useEffect(() => {
    if (!isOpen) return;
    const seq = ++buildSeqRef.current;
    setBuilding(true);
    setErrorMsg(null);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const built = await engine.buildProExport({
            format,
            outputWidth: formatMeta.supportsResize ? outW : snap.doc.width,
            outputHeight: formatMeta.supportsResize ? outH : snap.doc.height,
            quality: format === 'png' ? pngColors : quality,
            fitUnderSizeEnabled: formatMeta.supportsTargetSize && fitUnderSize,
            targetSizeKb: Math.max(5, targetSizeKb),
            matteColor,
          });
          if (seq !== buildSeqRef.current) return;
          setResult(built);

          if (format === 'pig') {
            try {
              const jsonLen = new Blob([engine.serializeProjectJsonString()]).size;
              if (seq === buildSeqRef.current) setLegacyJsonBytes(jsonLen);
            } catch {
              if (seq === buildSeqRef.current) setLegacyJsonBytes(null);
            }
          } else {
            setLegacyJsonBytes(null);
          }

          // For browser-displayable formats (PNG, JPEG, WebP), preview the EXACT encoded Blob!
          if (format === 'png' || format === 'jpeg' || format === 'webp') {
            const blob = built.blob ?? bytesToBlob(built.bytes, built.mime);
            const nextUrl = URL.createObjectURL(blob);
            if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
            previewUrlRef.current = nextUrl;
            setPreviewUrl(nextUrl);
          } else {
            if (previewUrlRef.current) {
              URL.revokeObjectURL(previewUrlRef.current);
              previewUrlRef.current = null;
            }
            setPreviewUrl(null);
          }
        } catch (err) {
          if (seq !== buildSeqRef.current) return;
          setErrorMsg(err instanceof Error ? err.message : String(err));
        } finally {
          if (seq === buildSeqRef.current) setBuilding(false);
        }
      })();
    }, 90);

    return () => window.clearTimeout(timer);
  }, [
    isOpen,
    format,
    formatMeta.supportsResize,
    formatMeta.supportsTargetSize,
    outW,
    outH,
    quality,
    pngColors,
    fitUnderSize,
    targetSizeKb,
    matteColor,
    snap.doc.width,
    snap.doc.height,
    engine,
  ]);

  if (!isOpen) return null;

  const aspect = snap.doc.width / Math.max(1, snap.doc.height);

  const applyScalePreset = (preset: '0.5' | '1' | '2' | 'custom') => {
    setScalePreset(preset);
    if (preset === 'custom') return;
    const mult = Number(preset);
    setOutW(Math.max(1, Math.min(8192, Math.round(snap.doc.width * mult))));
    setOutH(Math.max(1, Math.min(8192, Math.round(snap.doc.height * mult))));
  };

  const handleWidthChange = (raw: string) => {
    const val = Math.max(1, Math.min(8192, Math.round(Number(raw) || 1)));
    setScalePreset('custom');
    setOutW(val);
    if (lockAspect) {
      setOutH(Math.max(1, Math.min(8192, Math.round(val / aspect))));
    }
  };

  const handleHeightChange = (raw: string) => {
    const val = Math.max(1, Math.min(8192, Math.round(Number(raw) || 1)));
    setScalePreset('custom');
    setOutH(val);
    if (lockAspect) {
      setOutW(Math.max(1, Math.min(8192, Math.round(val * aspect))));
    }
  };

  const handleDownload = async () => {
    if (format === 'pig') {
      await engine.saveProjectPig({ saveAs: true });
      engine.setProExportModalOpen(false);
      return;
    }
    if (!result) return;
    const blob = result.blob ?? bytesToBlob(result.bytes, result.mime);
    downloadBlob(blob, result.filename);
    engine.setProExportModalOpen(false);
  };

  const activeImgSrc = previewUrl || fallbackPreviewUrl;
  const targetHit = result?.targetSizeResult?.hitTarget ?? false;
  const savingsRatio =
    format === 'pig' && result && legacyJsonBytes && result.sizeBytes > 0
      ? legacyJsonBytes / result.sizeBytes
      : null;

  return (
    <div
      data-pro-export-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B1F16]/60 p-2 sm:p-4"
      onClick={() => engine.setProExportModalOpen(false)}
    >
      <div
        className="comic-card flex max-h-[92vh] w-full max-w-5xl min-w-0 flex-col overflow-hidden bg-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#3B1F16] bg-[#FFF9F2] px-3.5 py-2.5 sm:px-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 font-display text-base font-extrabold text-[#3B1F16] sm:text-lg">
              <Download className="h-4 w-4 shrink-0 text-[#FF5470]" />
              <span>Export Image &amp; Save Project</span>
            </h2>
            <p className="text-[11px] font-bold text-[#6B4436]">
              Live preview, exact file size readout &amp; 1-click Target File Size optimizer — 100% private on your device.
            </p>
          </div>
          <button
            type="button"
            onClick={() => engine.setProExportModalOpen(false)}
            className="comic-btn comic-btn-white p-1.5"
            aria-label="Close Export dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: Live Preview + Controls */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 sm:p-4 lg:grid-cols-12">
          {/* Left Pane: Zoomable Live Output Preview */}
          <div className="flex min-w-0 flex-col gap-2 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 text-[11px] font-extrabold text-[#3B1F16]">
                <ZoomIn className="h-3.5 w-3.5 text-[#FF5470]" />
                <span>Live Output Preview</span>
                {building && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FFD23F] px-2 py-0.5 text-[10px]">
                    <Loader2 className="h-3 w-3 animate-spin" /> Optimizing…
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1">
                {(['fit', 0.5, 1, 2] as PreviewZoom[]).map((z) => (
                  <button
                    key={String(z)}
                    type="button"
                    data-export-zoom-btn={String(z)}
                    onClick={() => setPreviewZoom(z)}
                    className={`rounded-lg border-2 border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                      previewZoom === z ? 'bg-[#FFD23F] text-[#3B1F16]' : 'bg-white text-[#5C3629] hover:bg-[#FFF0F6]'
                    }`}
                  >
                    {z === 'fit' ? 'Fit' : `${Math.round(z * 100)}%`}
                  </button>
                ))}
              </div>
            </div>

            {/* Preview Viewport */}
            <div
              className={`relative flex h-56 w-full items-center justify-center overflow-auto rounded-2xl border-2 border-[#3B1F16] sm:h-72 lg:h-[360px] ${
                formatMeta.supportsTransparency ? 'checkerboard-bg' : ''
              }`}
              style={!formatMeta.supportsTransparency ? { backgroundColor: matteColor } : undefined}
            >
              {activeImgSrc ? (
                <img
                  src={activeImgSrc}
                  alt="Live export preview"
                  className={
                    previewZoom === 'fit'
                      ? 'max-h-full max-w-full object-contain'
                      : 'max-w-none shrink-0'
                  }
                  style={
                    previewZoom === 'fit'
                      ? undefined
                      : {
                          width: Math.max(16, Math.round((result?.width ?? outW) * previewZoom)),
                          height: Math.max(16, Math.round((result?.height ?? outH) * previewZoom)),
                          imageRendering: previewZoom >= 2 ? 'pixelated' : 'auto',
                        }
                  }
                />
              ) : (
                <div className="text-xs font-bold text-[#6B4436]">Rendering preview…</div>
              )}

              {format === 'pig' && (
                <div className="pointer-events-none absolute top-2 left-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFD23F] px-2.5 py-1 text-[10px] font-extrabold text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]">
                  <FileArchive className="mr-1 inline h-3.5 w-3.5" />
                  Lossless .pig Project Archive
                </div>
              )}
              {format === 'psd' && (
                <div className="pointer-events-none absolute top-2 left-2 rounded-xl border-2 border-[#3B1F16] bg-[#93C5FD] px-2.5 py-1 text-[10px] font-extrabold text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]">
                  <Layers className="mr-1 inline h-3.5 w-3.5" />
                  Editable Multi-Layer Photoshop PSD
                </div>
              )}
            </div>

            {/* Live Exact Byte/KB/MB & Dimensions Readout */}
            <div
              data-export-size-readout
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] px-3 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-xl border-2 border-[#3B1F16] bg-[#FFD23F] px-2.5 py-0.5 font-display text-sm font-extrabold text-[#3B1F16]">
                  {result ? formatBytes(result.sizeBytes) : '—'}
                </span>
                <span className="font-extrabold text-[#3B1F16]">
                  {result ? `${result.width} × ${result.height} px` : `${outW} × ${outH} px`}
                </span>
                <span className="text-[11px] font-bold text-[#6B4436]">
                  {result?.qualitySummary ?? formatMeta.label}
                </span>
              </div>

              {formatMeta.supportsTargetSize && fitUnderSize && result?.targetSizeResult && (
                <span
                  data-target-size-status
                  className={`inline-flex items-center gap-1 rounded-full border-2 border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                    targetHit ? 'bg-[#DCFCE7] text-[#14532D]' : 'bg-[#FEF3C7] text-[#92400E]'
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                  {targetHit
                    ? `Fits under ${targetSizeKb} KB (${result.targetSizeResult.iterations} ${
                        result.targetSizeResult.iterations === 1 ? 'check' : 'checks'
                      })`
                    : `Smallest is ${formatBytes(result.sizeBytes)} — try smaller px or WebP`}
                </span>
              )}

              {savingsRatio && savingsRatio > 1.15 && (
                <span className="inline-flex items-center gap-1 rounded-full border-2 border-[#3B1F16] bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-extrabold text-[#14532D]">
                  <Sparkles className="h-3 w-3 shrink-0" />
                  {savingsRatio.toFixed(1)}× smaller than .pigture.json!
                </span>
              )}
            </div>

            {errorMsg && (
              <div className="rounded-xl border-2 border-[#3B1F16] bg-[#FFE4E6] px-3 py-2 text-xs font-bold text-[#9F1239]">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Right Pane: Format, Dimensions & Target File Size Optimizer */}
          <div className="flex min-w-0 flex-col gap-3 lg:col-span-5">
            {/* 1. Format Picker */}
            <div>
              <p className="mb-1.5 font-display text-xs font-extrabold uppercase text-[#3B1F16]">
                1. Choose File Format
              </p>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
                {PRO_EXPORT_FORMATS.map((f) => {
                  const active = f.id === format;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      data-export-format={f.id}
                      onClick={() => setFormat(f.id)}
                      className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1.5 text-left text-xs font-extrabold transition-all ${
                        active
                          ? 'bg-[#FF5470] text-white shadow-[2px_2px_0_#3B1F16]'
                          : 'bg-white text-[#3B1F16] hover:bg-[#FFF0F6]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>{f.shortLabel}</span>
                        <span
                          className={`rounded px-1 text-[9px] uppercase ${
                            active ? 'bg-white/20 text-white' : 'bg-[#FFF9F2] text-[#6B4436]'
                          }`}
                        >
                          .{f.ext}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] font-bold text-[#6B4436]">{formatMeta.plainHint}</p>
            </div>

            {/* 2. Dimensions & Scale */}
            {formatMeta.supportsResize && (
              <div className="rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="font-display text-xs font-extrabold uppercase text-[#3B1F16]">
                    2. Output Size &amp; Scale
                  </span>
                  <div className="flex items-center gap-1">
                    {(['0.5', '1', '2', 'custom'] as const).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        data-export-scale-btn={sc}
                        onClick={() => applyScalePreset(sc)}
                        className={`rounded-lg border border-[#3B1F16] px-1.5 py-0.5 text-[10px] font-extrabold ${
                          scalePreset === sc ? 'bg-[#FFD23F] text-[#3B1F16]' : 'bg-white text-[#5C3629]'
                        }`}
                      >
                        {sc === 'custom' ? 'Custom' : `${sc}×`}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="min-w-0 flex-1 text-[10px] font-extrabold text-[#5C3629]">
                    Width (px)
                    <input
                      type="number"
                      min={1}
                      max={8192}
                      value={outW}
                      onChange={(e) => handleWidthChange(e.target.value)}
                      className="comic-input mt-0.5 w-full py-1 text-xs font-extrabold"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setLockAspect((v) => !v)}
                    className={`mt-4 rounded-xl border-2 border-[#3B1F16] p-1.5 ${
                      lockAspect ? 'bg-[#FFD23F]' : 'bg-white'
                    }`}
                    title={lockAspect ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                    aria-label="Toggle aspect ratio lock"
                  >
                    {lockAspect ? <Link2 className="h-3.5 w-3.5" /> : <Link2Off className="h-3.5 w-3.5" />}
                  </button>
                  <label className="min-w-0 flex-1 text-[10px] font-extrabold text-[#5C3629]">
                    Height (px)
                    <input
                      type="number"
                      min={1}
                      max={8192}
                      value={outH}
                      onChange={(e) => handleHeightChange(e.target.value)}
                      className="comic-input mt-0.5 w-full py-1 text-xs font-extrabold"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* 3. Target File Size Optimizer + Quality Controls */}
            {formatMeta.supportsTargetSize && (
              <div className="rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-2.5">
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
                    <Gauge className="h-4 w-4 text-[#FF5470]" />
                    <span>Fit Under File Size (KB / MB)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={fitUnderSize}
                    onChange={(e) => setFitUnderSize(e.target.checked)}
                    data-target-size-toggle
                    className="h-4 w-4 accent-[#FF5470]"
                  />
                </label>

                {fitUnderSize ? (
                  <div className="mt-2 space-y-2">
                    <div className="flex flex-wrap gap-1">
                      {TARGET_SIZE_PRESETS_KB.map((p) => (
                        <button
                          key={p.kb}
                          type="button"
                          data-target-size-preset={String(p.kb)}
                          onClick={() => setTargetSizeKb(p.kb)}
                          className={`rounded-lg border-2 border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                            targetSizeKb === p.kb
                              ? 'bg-[#FFD23F] text-[#3B1F16]'
                              : 'bg-white text-[#5C3629] hover:bg-[#FFF9F2]'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <label className="flex items-center gap-2 text-[11px] font-extrabold text-[#3B1F16]">
                      <span>Max size (KB):</span>
                      <input
                        type="number"
                        min={10}
                        max={25000}
                        step={10}
                        value={targetSizeKb}
                        onChange={(e) =>
                          setTargetSizeKb(Math.max(10, Math.min(25000, Number(e.target.value) || 200)))
                        }
                        data-target-size-input
                        className="comic-input w-28 py-1 text-xs font-extrabold"
                      />
                    </label>
                    <p className="text-[10px] font-bold text-[#5C3629]">
                      Auto-tunes {format === 'png' ? 'color palette (2–256 colors)' : 'encoder quality'} via fast binary search so your file fits cleanly under your size cap!
                    </p>
                  </div>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    {format === 'png' ? (
                      <>
                        <div className="flex items-center justify-between text-[11px] font-extrabold text-[#3B1F16]">
                          <span>PNG Compression</span>
                          <span>{pngColors === 0 ? 'Lossless (Full Color)' : `${pngColors} colors`}</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {[
                            { label: 'Lossless', val: 0 },
                            { label: '256 colors', val: 256 },
                            { label: '128 colors', val: 128 },
                            { label: '64 colors', val: 64 },
                          ].map((opt) => (
                            <button
                              key={opt.val}
                              type="button"
                              onClick={() => setPngColors(opt.val)}
                              className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                                pngColors === opt.val ? 'bg-[#FFD23F]' : 'bg-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-[11px] font-extrabold text-[#3B1F16]">
                          <span>Picture Quality</span>
                          <span>{quality}%</span>
                        </div>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          value={quality}
                          onChange={(e) => setQuality(Number(e.target.value))}
                          className="w-full accent-[#FF5470]"
                        />
                      </>
                    )}
                  </div>
                )}

                {!formatMeta.supportsTransparency && (
                  <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#3B1F16]/15 pt-2 text-[11px] font-extrabold text-[#3B1F16]">
                    <span>Background Matte</span>
                    <div className="flex items-center gap-1">
                      {['#FFFFFF', '#FFF9F2', '#000000'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setMatteColor(hex)}
                          className={`h-5 w-5 rounded-md border-2 border-[#3B1F16] ${
                            matteColor === hex ? 'ring-2 ring-[#FF5470]' : ''
                          }`}
                          style={{ backgroundColor: hex }}
                          title={`Set background matte ${hex}`}
                        />
                      ))}
                      <input
                        type="color"
                        value={matteColor}
                        onChange={(e) => setMatteColor(e.target.value)}
                        className="h-5 w-7 cursor-pointer rounded border border-[#3B1F16]"
                        aria-label="Custom background matte color"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Layered PSD Summary */}
            {format === 'psd' && result?.psdSummary && (
              <div className="rounded-2xl border-2 border-[#3B1F16] bg-[#EFF6FF] p-3 text-xs">
                <p className="font-display font-extrabold text-[#1E3A8A]">
                  What&apos;s preserved inside your Layered PSD:
                </p>
                <ul className="mt-1 space-y-0.5 text-[11px] font-bold text-[#1E40AF]">
                  <li>• {result.psdSummary.layerCount} editable layers &amp; {result.psdSummary.groupCount} nested folder groups</li>
                  <li>• {result.psdSummary.maskCount} non-destructive layer masks &amp; clipping masks</li>
                  <li>• {result.psdSummary.textLayerCount} editable text layers &amp; all 27 blend modes</li>
                </ul>
              </div>
            )}

            {/* Compact .pig Archive Summary */}
            {format === 'pig' && (
              <div className="rounded-2xl border-2 border-[#3B1F16] bg-[#DCFCE7] p-3 text-xs">
                <p className="font-display font-extrabold text-[#14532D]">
                  100% Lossless Local PigTure Studio Archive (.pig)
                </p>
                <p className="mt-1 text-[11px] font-bold text-[#166534]">
                  Keeps every layer, folder, paint tile, mask, fx style, adjustment, Smart Filter, vector path, custom font, 3D LUT, warp, guide &amp; A/B/C Look Snapshot locally on your computer.
                </p>
                {result?.pigSummary && (
                  <p className="mt-1.5 text-[10px] font-extrabold text-[#14532D]">
                    Packed: {result.pigSummary.assetCount} images • {result.pigSummary.tileCount} sparse tiles
                    {result.pigSummary.fontCount > 0 ? ` • ${result.pigSummary.fontCount} custom fonts` : ''}
                    {result.pigSummary.lutCount > 0 ? ` • ${result.pigSummary.lutCount} LUTs` : ''}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    engine.saveProjectJson();
                    engine.setProExportModalOpen(false);
                  }}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-1 text-[10px] font-extrabold text-[#3B1F16] hover:bg-[#FFD23F]"
                >
                  <Save className="h-3 w-3" /> Or save legacy .pigture.json
                  {legacyJsonBytes ? ` (${formatBytes(legacyJsonBytes)})` : ''}
                </button>
              </div>
            )}

            {/* Action Buttons */}
            <div className="mt-auto flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => engine.setProExportModalOpen(false)}
                className="comic-btn comic-btn-white px-3 py-2 text-xs"
              >
                Close
              </button>
              <button
                type="button"
                data-export-download-btn
                disabled={building || (!result && format !== 'pig')}
                onClick={() => void handleDownload()}
                className="comic-btn comic-btn-green px-4 py-2 text-xs sm:text-sm"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>
                  {format === 'pig'
                    ? `Save Project (.pig)${result ? ` • ${formatBytes(result.sizeBytes)}` : ''}`
                    : `Download ${formatMeta.shortLabel}${result ? ` (${formatBytes(result.sizeBytes)})` : ''}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
