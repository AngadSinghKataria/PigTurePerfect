import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  Check,
  Copy,
  Download,
  Play,
  RefreshCw,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, formatBytes } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import { createSampleCanvas } from '@/lib/sampleImages';
import {
  DEFAULT_BREAKPOINTS,
  buildLqipBitmap,
  buildVariantFilename,
  computeResponsiveWidths,
  decodeBlurHash,
  encodeBlurHash,
  extractDominantColor,
  generateCssBlurUpSnippet,
  generateImgSrcsetHtml,
  generateManifestJson,
  generatePictureHtml,
  parseBreakpointsInput,
  resizeForBreakpoint,
  sanitizeBaseName,
  type DominantColorInfo,
  type ResponsiveFormat,
  type ResponsiveVariantMeta,
} from '@/lib/engines/responsiveSrcset';

interface GeneratedVariant extends ResponsiveVariantMeta {
  blob: Blob;
}

type SnippetTab = 'picture' | 'img' | 'css' | 'manifest';
type PreviewMode = 'photo' | 'blurhash' | 'lqip';

const PRESET_WIDTH_CHIPS = [320, 480, 640, 960, 1280, 1600, 1920];

export const ResponsiveSrcsetTool: React.FC = () => {
  const [sourceCanvas, setSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [filename, setFilename] = useState('sunset-photo.png');
  const [sourceBytes, setSourceBytes] = useState(0);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string>('');

  // Settings
  const [breakpoints, setBreakpoints] = useState<number[]>(DEFAULT_BREAKPOINTS);
  const [customWidthsText, setCustomWidthsText] = useState(DEFAULT_BREAKPOINTS.join(', '));
  const [includeWebp, setIncludeWebp] = useState(true);
  const [fallbackFormat, setFallbackFormat] = useState<'jpeg' | 'png' | 'none'>('jpeg');
  const [quality, setQuality] = useState(82);
  const [compX, setCompX] = useState(4);
  const [compY, setCompY] = useState(3);
  const [altText, setAltText] = useState('Responsive web photo');
  const [sizesAttr, setSizesAttr] = useState('(max-width: 640px) 100vw, (max-width: 1280px) 80vw, 1280px');
  const [pathPrefix, setPathPrefix] = useState('/images');

  // Computed placeholder outputs
  const [blurHash, setBlurHash] = useState('');
  const [blurHashPreviewUrl, setBlurHashPreviewUrl] = useState('');
  const [lqipDataUri, setLqipDataUri] = useState('');
  const [dominant, setDominant] = useState<DominantColorInfo | null>(null);

  // Generated variants
  const [variants, setVariants] = useState<GeneratedVariant[]>([]);
  const [generating, setGenerating] = useState(false);
  const [zipping, setZipping] = useState(false);

  // Preview & Snippets UI
  const [previewMode, setPreviewMode] = useState<PreviewMode>('photo');
  const [snippetTab, setSnippetTab] = useState<SnippetTab>('picture');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Slow-Network Blur-Up Simulation State
  const [simulating, setSimulating] = useState(false);
  const [simStage, setSimStage] = useState<'idle' | 'color' | 'blurhash' | 'loaded'>('idle');
  const [simProgress, setSimProgress] = useState(0);
  const simTimersRef = useRef<number[]>([]);

  const clearSimTimers = () => {
    for (const id of simTimersRef.current) window.clearTimeout(id);
    simTimersRef.current = [];
  };

  useEffect(() => () => clearSimTimers(), []);

  const loadSourceCanvas = useCallback(
    async (canvas: HTMLCanvasElement, name: string, fileSize?: number) => {
      clearSimTimers();
      setSimulating(false);
      setSimStage('idle');
      setSimProgress(0);

      // For the built-in sample, render a crisp 1440x960 version so 4 responsive breakpoints generate
      const finalCanvas =
        name === 'pigture-sunset-raw.png' && !fileSize
          ? createSampleCanvas('sunset-raw', 1440, 960)
          : canvas;

      setSourceCanvas(finalCanvas);
      setFilename(name);
      setAltText(
        sanitizeBaseName(name)
          .replace(/[-_]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase())
      );
      setSourcePreviewUrl(finalCanvas.toDataURL('image/jpeg', 0.9));

      if (fileSize) {
        setSourceBytes(fileSize);
      } else {
        const b = await canvasToBlob(finalCanvas, 'image/png');
        setSourceBytes(b.size);
      }
    },
    []
  );

  usePendingImage((c, name, blob) => {
    loadSourceCanvas(c, name, blob?.size);
  });

  // Compute BlurHash, Dominant Color & LQIP whenever source or BlurHash components change
  useEffect(() => {
    if (!sourceCanvas) return;
    const bmp = canvasToBitmap(sourceCanvas);
    const dom = extractDominantColor(bmp);
    setDominant(dom);

    const hash = encodeBlurHash(bmp, compX, compY);
    setBlurHash(hash);

    const decodedW = 64;
    const decodedH = Math.max(16, Math.round((bmp.height * decodedW) / bmp.width));
    const decodedBmp = decodeBlurHash(hash, decodedW, decodedH);
    const decodedCanvas = bitmapToCanvas(decodedBmp);
    setBlurHashPreviewUrl(decodedCanvas.toDataURL('image/png'));

    const lqipBmp = buildLqipBitmap(bmp, 24);
    const lqipCanvas = bitmapToCanvas(lqipBmp);
    const webpUri = lqipCanvas.toDataURL('image/webp', 0.65);
    setLqipDataUri(
      webpUri.startsWith('data:image/webp')
        ? webpUri
        : lqipCanvas.toDataURL('image/jpeg', 0.65)
    );
  }, [sourceCanvas, compX, compY]);

  const activeDimensions = useMemo(() => {
    if (!sourceCanvas) return [];
    return computeResponsiveWidths(sourceCanvas.width, sourceCanvas.height, breakpoints);
  }, [sourceCanvas, breakpoints]);

  const skippedWidths = useMemo(() => {
    if (!sourceCanvas) return [];
    return breakpoints.filter((w) => w > sourceCanvas.width);
  }, [sourceCanvas, breakpoints]);

  // Generate responsive resized variants using Lanczos-3
  useEffect(() => {
    if (!sourceCanvas) return;
    let cancelled = false;

    const run = async () => {
      setGenerating(true);
      try {
        const srcBmp = canvasToBitmap(sourceCanvas);
        const dims = computeResponsiveWidths(sourceCanvas.width, sourceCanvas.height, breakpoints);

        const formats: ResponsiveFormat[] = [];
        if (includeWebp) formats.push('webp');
        if (fallbackFormat !== 'none') formats.push(fallbackFormat);
        if (formats.length === 0) formats.push('webp');

        const built: GeneratedVariant[] = [];

        for (const dim of dims) {
          if (cancelled) return;
          const resizedBmp = resizeForBreakpoint(srcBmp, dim.width, dim.height);
          const resizedCanvas = bitmapToCanvas(resizedBmp);

          for (const fmt of formats) {
            if (cancelled) return;
            let encodeCanvas = resizedCanvas;
            if (fmt === 'jpeg') {
              const flat = document.createElement('canvas');
              flat.width = resizedCanvas.width;
              flat.height = resizedCanvas.height;
              const fctx = flat.getContext('2d')!;
              fctx.fillStyle = '#FFFFFF';
              fctx.fillRect(0, 0, flat.width, flat.height);
              fctx.drawImage(resizedCanvas, 0, 0);
              encodeCanvas = flat;
            }
            const mime =
              fmt === 'webp' ? 'image/webp' : fmt === 'jpeg' ? 'image/jpeg' : 'image/png';
            const blob = await canvasToBlob(
              encodeCanvas,
              mime,
              fmt === 'png' ? undefined : quality / 100
            );
            built.push({
              width: dim.width,
              height: dim.height,
              format: fmt,
              filename: buildVariantFilename(filename, dim.width, fmt),
              bytes: blob.size,
              blob,
            });
          }

          // Yield briefly so UI remains responsive on mobile
          await new Promise((r) => setTimeout(r, 0));
        }

        if (!cancelled) {
          setVariants(built);
        }
      } finally {
        if (!cancelled) setGenerating(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [sourceCanvas, filename, breakpoints, includeWebp, fallbackFormat, quality]);

  const snippetOptions = useMemo(
    () => ({
      variants,
      sourceWidth: sourceCanvas?.width ?? 1,
      sourceHeight: sourceCanvas?.height ?? 1,
      alt: altText,
      sizes: sizesAttr,
      pathPrefix,
      dominantHex: dominant?.hex,
      lqipDataUri,
      blurHash,
      blurHashComponents: { x: compX, y: compY },
      baseName: filename,
    }),
    [
      variants,
      sourceCanvas,
      altText,
      sizesAttr,
      pathPrefix,
      dominant,
      lqipDataUri,
      blurHash,
      compX,
      compY,
      filename,
    ]
  );

  const activeSnippet = useMemo(() => {
    if (variants.length === 0) return '';
    if (snippetTab === 'picture') return generatePictureHtml(snippetOptions);
    if (snippetTab === 'img') return generateImgSrcsetHtml(snippetOptions);
    if (snippetTab === 'css') return generateCssBlurUpSnippet(snippetOptions);
    return generateManifestJson(snippetOptions);
  }, [variants.length, snippetTab, snippetOptions]);

  const copyText = async (text: string, key: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  };

  const handleToggleWidthChip = (w: number) => {
    setBreakpoints((prev) => {
      const exists = prev.includes(w);
      const next = exists
        ? prev.length > 1
          ? prev.filter((x) => x !== w)
          : prev
        : [...prev, w].sort((a, b) => a - b);
      setCustomWidthsText(next.join(', '));
      return next;
    });
  };

  const handleApplyCustomWidths = () => {
    const parsed = parseBreakpointsInput(customWidthsText);
    if (parsed.length > 0) {
      setBreakpoints(parsed);
      setCustomWidthsText(parsed.join(', '));
    }
  };

  const runSlowNetworkSimulation = () => {
    clearSimTimers();
    setSimulating(true);
    setSimStage('color');
    setSimProgress(15);

    simTimersRef.current.push(
      window.setTimeout(() => {
        setSimStage('blurhash');
        setSimProgress(55);
      }, 550),
      window.setTimeout(() => {
        setSimProgress(85);
      }, 1300),
      window.setTimeout(() => {
        setSimStage('loaded');
        setSimProgress(100);
      }, 1900),
      window.setTimeout(() => {
        setSimulating(false);
      }, 2800)
    );
  };

  const handleDownloadZip = async () => {
    if (variants.length === 0) return;
    setZipping(true);
    try {
      const zip = new JSZip();
      for (const v of variants) {
        zip.file(v.filename, v.blob);
      }
      zip.file('manifest.json', generateManifestJson(snippetOptions));
      zip.file('picture-snippet.html', generatePictureHtml(snippetOptions));
      zip.file('blur-up.css', generateCssBlurUpSnippet(snippetOptions));
      const blob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(blob, `${sanitizeBaseName(filename)}-responsive-pack.zip`);
    } finally {
      setZipping(false);
    }
  };

  if (!sourceCanvas) {
    return (
      <ImageDropzone
        samplePreset="sunset-raw"
        sampleLabel="Try Sample Photo"
        onImageLoaded={(c, name, file) => loadSourceCanvas(c, name, file?.size)}
      />
    );
  }

  const totalPackBytes = variants.reduce((acc, v) => acc + v.bytes, 0);

  return (
    <div className="space-y-5" data-srcset-workspace>
      {/* Top Status Bar */}
      <div className="comic-card-pink flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="comic-pill bg-white text-xs text-[#3B1F16]">
            {sourceCanvas.width} × {sourceCanvas.height}px ({formatBytes(sourceBytes)})
          </span>
          <span className="comic-pill bg-[#57CC99] text-xs font-extrabold text-[#3B1F16]">
            {generating
              ? 'Building sharp sizes...'
              : `${variants.length} Ready Files (${formatBytes(totalPackBytes)} total)`}
          </span>
          {skippedWidths.length > 0 && (
            <span className="comic-pill bg-[#FFF8D6] text-xs text-[#3B1F16]">
              Skipped {skippedWidths.map((w) => `${w}px`).join(', ')} (no blurry upscaling!)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={generating || zipping || variants.length === 0}
            className="comic-btn comic-btn-primary px-3.5 py-1.5 text-xs"
          >
            <Archive className="h-3.5 w-3.5" />
            {zipping ? 'Packing ZIP...' : 'Download All + manifest.json (ZIP)'}
          </button>
          <button
            type="button"
            onClick={() => {
              clearSimTimers();
              setSourceCanvas(null);
              setVariants([]);
            }}
            className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
          >
            Pick Another Pic
          </button>
        </div>
      </div>

      {/* Main Responsive Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Interactive Blur-Up Preview, Variant Table & Code Snippets */}
        <div className="min-w-0 space-y-5 lg:col-span-7">
          {/* Interactive BlurHash & Slow-Network Preview Card */}
          <div className="comic-card bg-white p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['photo', 'Sharp Photo'],
                    ['blurhash', 'BlurHash Preview'],
                    ['lqip', 'Tiny LQIP'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      clearSimTimers();
                      setSimulating(false);
                      setSimStage('idle');
                      setPreviewMode(mode);
                    }}
                    className={`comic-btn px-3 py-1.5 text-xs ${
                      !simulating && previewMode === mode ? 'comic-btn-pink' : 'comic-btn-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={runSlowNetworkSimulation}
                className="comic-btn comic-btn-yellow px-3 py-1.5 text-xs"
              >
                <Play className="h-3.5 w-3.5" />
                Simulate Slow-Network Blur-Up
              </button>
            </div>

            {/* Visual Stage */}
            <div
              className="relative w-full max-w-full overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16]"
              style={{
                aspectRatio: `${sourceCanvas.width} / ${sourceCanvas.height}`,
                maxHeight: '360px',
                backgroundColor: dominant?.hex || '#FFF0F6',
              }}
            >
              {/* Layer 1: Decoded BlurHash / LQIP */}
              {blurHashPreviewUrl && (
                <img
                  src={previewMode === 'lqip' && !simulating ? lqipDataUri : blurHashPreviewUrl}
                  alt="BlurHash instant placeholder"
                  className="absolute inset-0 h-full w-full object-cover transition-opacity duration-500"
                  style={{
                    opacity: simulating
                      ? simStage === 'color'
                        ? 0
                        : 1
                      : previewMode === 'photo'
                        ? 1
                        : 1,
                    filter: previewMode === 'lqip' && !simulating ? 'blur(12px)' : 'none',
                    transform: previewMode === 'lqip' && !simulating ? 'scale(1.06)' : 'none',
                  }}
                />
              )}

              {/* Layer 2: Full Crisp Photo */}
              {sourcePreviewUrl && (
                <img
                  src={sourcePreviewUrl}
                  alt={altText}
                  className="absolute inset-0 h-full w-full object-cover transition-all duration-700"
                  style={{
                    opacity: simulating
                      ? simStage === 'loaded'
                        ? 1
                        : 0
                      : previewMode === 'photo'
                        ? 1
                        : 0,
                    filter: simulating && simStage !== 'loaded' ? 'blur(16px)' : 'blur(0px)',
                    transform: simulating && simStage !== 'loaded' ? 'scale(1.05)' : 'scale(1)',
                  }}
                />
              )}

              {/* Simulated Slow-Network Overlay Banner */}
              {simulating && (
                <div className="absolute right-3 bottom-3 left-3 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2]/95 px-3 py-2 text-xs font-extrabold text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <Wifi className="h-3.5 w-3.5 text-[#FF5470]" />
                      {simStage === 'color' && 'Step 1: Instant Dominant Color'}
                      {simStage === 'blurhash' && 'Step 2: Instant BlurHash Glow (0 KB wait!)'}
                      {simStage === 'loaded' && 'Step 3: Crisp WebP Photo Loaded!'}
                    </span>
                    <span>{simProgress}%</span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full border border-[#3B1F16] bg-[#FFE4F0]">
                    <div
                      className="h-full bg-[#57CC99] transition-all duration-500"
                      style={{ width: `${simProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Instant Placeholder Cards: BlurHash + Dominant Color + LQIP */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {/* BlurHash String */}
              <div className="min-w-0 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xs font-extrabold text-[#FF5470]">
                    BlurHash ({compX}×{compY} • {blurHash.length} chars)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(blurHash, 'blurhash')}
                    className="rounded-lg border-2 border-[#3B1F16] bg-white px-2 py-0.5 text-[11px] font-extrabold hover:bg-[#FFD23F]"
                  >
                    {copiedKey === 'blurhash' ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <p
                  data-blurhash-value
                  className="mt-1.5 rounded-xl border border-[#3B1F16]/25 bg-white px-2.5 py-1.5 font-mono text-xs font-bold break-all text-[#3B1F16]"
                >
                  {blurHash || '...'}
                </p>
              </div>

              {/* Dominant Color */}
              {dominant && (
                <div className="min-w-0 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-display text-xs font-extrabold text-[#FF5470]">
                      Main Color
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(dominant.hex, 'hex')}
                      className="rounded-lg border-2 border-[#3B1F16] bg-white px-2 py-0.5 text-[11px] font-extrabold hover:bg-[#FFD23F]"
                    >
                      {copiedKey === 'hex' ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span
                      className="h-7 w-7 shrink-0 rounded-lg border-2 border-[#3B1F16]"
                      style={{ backgroundColor: dominant.hex }}
                    />
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-extrabold text-[#3B1F16]">
                        {dominant.hex}
                      </p>
                      <p className="truncate text-[10px] font-bold text-[#6B4436]">
                        {dominant.rgb}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Tiny LQIP Strip */}
            {lqipDataUri && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-2">
                <div className="min-w-0 text-xs font-bold text-[#3B1F16]">
                  <span className="font-display font-extrabold text-[#FF5470]">Tiny Base64 LQIP:</span>{' '}
                  24px instant background ({formatBytes(lqipDataUri.length)} inline text)
                </div>
                <button
                  type="button"
                  onClick={() => copyText(lqipDataUri, 'lqip')}
                  className="rounded-lg border-2 border-[#3B1F16] bg-white px-2.5 py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]"
                >
                  {copiedKey === 'lqip' ? 'Copied LQIP!' : 'Copy Data URI'}
                </button>
              </div>
            )}
          </div>

          {/* Generated Variant Size Table */}
          <div className="comic-card bg-white p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
                Generated Responsive Sizes
              </h2>
              {generating && (
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#FF5470]">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Resizing with Lanczos-3...
                </span>
              )}
            </div>

            <div className="w-full max-w-full overflow-x-auto">
              <table className="w-full min-w-[440px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b-2 border-[#3B1F16] text-[11px] uppercase text-[#FF5470]">
                    <th className="py-2 pr-2 font-display font-extrabold">File</th>
                    <th className="py-2 pr-2 font-display font-extrabold">Size (px)</th>
                    <th className="py-2 pr-2 font-display font-extrabold">Format</th>
                    <th className="py-2 pr-2 font-display font-extrabold">Weight</th>
                    <th className="py-2 text-right font-display font-extrabold">Save</th>
                  </tr>
                </thead>
                <tbody>
                  {variants.map((v) => (
                    <tr
                      key={v.filename}
                      className="border-b border-[#3B1F16]/15 font-bold text-[#3B1F16]"
                    >
                      <td className="max-w-[180px] truncate py-2 pr-2 font-mono text-[11px]">
                        {v.filename}
                      </td>
                      <td className="py-2 pr-2 whitespace-nowrap">
                        {v.width} × {v.height}
                      </td>
                      <td className="py-2 pr-2">
                        <span
                          className={`rounded-full border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                            v.format === 'webp' ? 'bg-[#DCFCE7]' : 'bg-[#FFF8D6]'
                          }`}
                        >
                          {v.format}
                        </span>
                      </td>
                      <td className="py-2 pr-2 whitespace-nowrap">{formatBytes(v.bytes)}</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => downloadBlob(v.blob, v.filename)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-[#FFF9F2] px-2 py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]"
                        >
                          <Download className="h-3 w-3" />
                          Save
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Copyable HTML / CSS / Manifest Snippets */}
          <div className="comic-card bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['picture', '<picture> HTML'],
                    ['img', '<img srcset>'],
                    ['css', 'CSS Blur-Up'],
                    ['manifest', 'manifest.json'],
                  ] as const
                ).map(([tab, label]) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setSnippetTab(tab)}
                    className={`comic-btn px-3 py-1.5 text-xs ${
                      snippetTab === tab ? 'comic-btn-pink' : 'comic-btn-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => copyText(activeSnippet, `snippet-${snippetTab}`)}
                className="comic-btn comic-btn-yellow px-3 py-1.5 text-xs"
              >
                {copiedKey === `snippet-${snippetTab}` ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Code
                  </>
                )}
              </button>
            </div>

            <pre className="mt-3 max-h-64 w-full max-w-full overflow-auto rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3 font-mono text-[11px] leading-relaxed text-[#3B1F16]">
              {activeSnippet || 'Generating code snippet...'}
            </pre>
          </div>
        </div>

        {/* Right: Breakpoints, Formats & BlurHash Controls */}
        <div className="min-w-0 space-y-5 lg:col-span-5">
          {/* Width Breakpoints Card */}
          <div className="comic-card bg-white p-4 sm:p-5">
            <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
              Screen Width Sizes
            </h2>
            <p className="mt-0.5 text-xs font-semibold text-[#6B4436]">
              Pick the widths your website needs. We never stretch a photo bigger than its original size ({sourceCanvas.width}px).
            </p>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {PRESET_WIDTH_CHIPS.map((w) => {
                const selected = breakpoints.includes(w);
                const tooBig = w > sourceCanvas.width;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => handleToggleWidthChip(w)}
                    className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-xs font-extrabold transition-colors ${
                      selected
                        ? tooBig
                          ? 'bg-[#FFF8D6] text-[#7C4A3B] line-through'
                          : 'bg-[#FF5470] text-white shadow-[2px_2px_0_#3B1F16]'
                        : 'bg-[#FFF9F2] text-[#3B1F16] hover:bg-[#FFE4F0]'
                    }`}
                  >
                    {w}w
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={customWidthsText}
                onChange={(e) => setCustomWidthsText(e.target.value)}
                onBlur={handleApplyCustomWidths}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleApplyCustomWidths();
                }}
                aria-label="Custom width breakpoints"
                placeholder="320, 640, 960, 1280, 1920"
                className="comic-input min-w-0 flex-1 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={handleApplyCustomWidths}
                className="comic-btn comic-btn-sky px-3 py-1.5 text-xs"
              >
                Update
              </button>
            </div>

            <p className="mt-2 text-[11px] font-bold text-[#15803D]">
              Active ladder: {activeDimensions.map((d) => `${d.width}×${d.height}`).join(' • ')}
            </p>
          </div>

          {/* Formats & Quality Card */}
          <div className="comic-card bg-white p-4 sm:p-5">
            <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
              File Formats &amp; Sharpness
            </h2>

            <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
              <input
                type="checkbox"
                checked={includeWebp}
                onChange={() => setIncludeWebp((v) => !v)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#FF5470]"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-display text-sm font-extrabold text-[#3B1F16]">
                  Include Modern WebP
                </span>
                <span className="block text-[11px] font-semibold text-[#6B4436]">
                  Super tiny &amp; crisp — supported by all modern browsers
                </span>
              </span>
            </label>

            <div className="mt-3">
              <p className="font-display text-xs font-extrabold uppercase text-[#FF5470]">
                Backup Format (for older apps)
              </p>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['jpeg', 'JPEG'],
                    ['png', 'PNG'],
                    ['none', 'WebP Only'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFallbackFormat(val)}
                    className={`rounded-xl border-2 border-[#3B1F16] py-1.5 font-display text-xs font-extrabold ${
                      fallbackFormat === val
                        ? 'bg-[#FFD23F] text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]'
                        : 'bg-[#FFF9F2] text-[#5C3629]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between text-xs font-extrabold text-[#3B1F16]">
                <span>Photo Quality (WebP / JPEG)</span>
                <span className="rounded-full border-2 border-[#3B1F16] bg-[#FFF8D6] px-2 py-0.5">
                  {quality}%
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={95}
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
                className="pig-slider mt-2"
              />
            </div>
          </div>

          {/* BlurHash Grid & HTML Options Card */}
          <div className="comic-card-yellow p-4 sm:p-5">
            <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
              BlurHash &amp; HTML Details
            </h2>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#3B1F16]">BlurHash Width (X)</p>
                <div className="mt-1.5 grid grid-cols-4 gap-1">
                  {[3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCompX(n)}
                      className={`rounded-lg border-2 border-[#3B1F16] py-1 font-display text-xs font-extrabold ${
                        compX === n ? 'bg-[#FF5470] text-white' : 'bg-white text-[#3B1F16]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#3B1F16]">BlurHash Height (Y)</p>
                <div className="mt-1.5 grid grid-cols-4 gap-1">
                  {[3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCompY(n)}
                      className={`rounded-lg border-2 border-[#3B1F16] py-1 font-display text-xs font-extrabold ${
                        compY === n ? 'bg-[#FF5470] text-white' : 'bg-white text-[#3B1F16]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-2.5">
              <div>
                <label className="block text-xs font-extrabold text-[#3B1F16]">
                  Image Alt Description
                </label>
                <input
                  type="text"
                  value={altText}
                  onChange={(e) => setAltText(e.target.value)}
                  className="comic-input mt-1 w-full max-w-full py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold text-[#3B1F16]">
                  HTML Folder Prefix
                </label>
                <input
                  type="text"
                  value={pathPrefix}
                  onChange={(e) => setPathPrefix(e.target.value)}
                  placeholder="/images"
                  className="comic-input mt-1 w-full max-w-full py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold text-[#3B1F16]">
                  HTML <code>sizes</code> Rule
                </label>
                <input
                  type="text"
                  value={sizesAttr}
                  onChange={(e) => setSizesAttr(e.target.value)}
                  className="comic-input mt-1 w-full max-w-full py-1.5 font-mono text-xs"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={generating || zipping || variants.length === 0}
              className="comic-btn comic-btn-green mt-4 w-full text-sm"
            >
              <Sparkles className="h-4 w-4" />
              {zipping
                ? 'Building ZIP Bundle...'
                : `Download ZIP (${variants.length} Images + manifest.json)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
