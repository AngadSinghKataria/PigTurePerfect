import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Upload,
  Sparkles,
  ShieldCheck,
  Copy,
  Check,
  Download,
  Archive,
  Code2,
  Eye,
  Layers,
  Trash2,
  Plus,
  FileCode2,
} from 'lucide-react';
import { downloadBlob, formatBytes } from '@/lib/download';
import {
  BLOATED_SAMPLE_SVG,
  DEFAULT_SVG_OPTIMIZE_OPTIONS,
  buildWireframeSvg,
  optimizeSvgWithGzip,
  svgToCssBackgroundSnippet,
  svgToCssDataUri,
  svgToReactJsx,
  type SvgOptimizeOptions,
  type SvgOptimizeResult,
} from '@/lib/engines/svgOptimizer';

interface SvgItem {
  id: string;
  name: string;
  rawSvg: string;
  result?: SvgOptimizeResult;
  error?: string;
}

type BackdropMode = 'checker' | 'light' | 'dark';
type CodeTab = 'svg' | 'jsx' | 'css';

function stripExt(name: string): string {
  return name.replace(/\.svg$/i, '') || 'icon';
}

function makeBlobUrl(svg: string): string {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  return URL.createObjectURL(blob);
}

export const SvgOptimizerTool: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<SvgItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [options, setOptions] = useState<SvgOptimizeOptions>(DEFAULT_SVG_OPTIMIZE_OPTIONS);

  const [viewStage, setViewStage] = useState<'after' | 'before'>('after');
  const [backdrop, setBackdrop] = useState<BackdropMode>('checker');
  const [wireframe, setWireframe] = useState(false);

  const [codeTab, setCodeTab] = useState<CodeTab>('svg');
  const [jsxName, setJsxName] = useState('PiggyBadgeIcon');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');
  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [zipping, setZipping] = useState(false);

  const activeItem = useMemo(
    () => items.find((it) => it.id === activeId) ?? items[0] ?? null,
    [items, activeId]
  );

  // Re-optimize all loaded items whenever options or raw SVG inputs change
  const rawSignature = useMemo(
    () => items.map((it) => `${it.id}:${it.rawSvg.length}:${it.rawSvg.slice(0, 48)}`).join('|'),
    [items]
  );

  useEffect(() => {
    if (items.length === 0) return;
    let cancelled = false;

    const run = async () => {
      const updated = await Promise.all(
        items.map(async (item) => {
          try {
            const res = await optimizeSvgWithGzip(item.rawSvg, options);
            return { ...item, result: res, error: undefined };
          } catch (err) {
            return {
              ...item,
              result: undefined,
              error: err instanceof Error ? err.message : 'Could not clean this SVG.',
            };
          }
        })
      );
      if (!cancelled) {
        setItems(updated);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, rawSignature]);

  const addSvgEntries = useCallback((entries: Array<{ name: string; rawSvg: string }>) => {
    setUploadError(null);
    const created: SvgItem[] = entries.map((e, i) => ({
      id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      name: e.name.endsWith('.svg') ? e.name : `${e.name}.svg`,
      rawSvg: e.rawSvg,
    }));
    if (created.length === 0) return;
    setItems((prev) => [...prev, ...created]);
    setActiveId(created[0].id);
    const suggestedName = stripExt(created[0].name)
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join('');
    if (suggestedName) setJsxName(`${suggestedName}Icon`);
  }, []);

  const handleFiles = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      setUploadError(null);
      const files = Array.from(fileList);
      const loaded: Array<{ name: string; rawSvg: string }> = [];
      for (const f of files) {
        try {
          const text = await f.text();
          if (!/<svg[\s>]/i.test(text)) {
            setUploadError(`"${f.name}" does not look like an SVG file (missing <svg> tag).`);
            continue;
          }
          loaded.push({ name: f.name, rawSvg: text });
        } catch {
          setUploadError(`Could not read "${f.name}".`);
        }
      }
      if (loaded.length > 0) {
        addSvgEntries(loaded);
      }
    },
    [addSvgEntries]
  );

  const handleLoadSample = useCallback(() => {
    addSvgEntries([{ name: 'piggy-sticker-bloated.svg', rawSvg: BLOATED_SAMPLE_SVG }]);
  }, [addSvgEntries]);

  const handlePasteSubmit = useCallback(() => {
    const trimmed = pasteDraft.trim();
    if (!/<svg[\s>]/i.test(trimmed)) {
      setUploadError('Please paste valid SVG code that contains an <svg>...</svg> tag.');
      return;
    }
    addSvgEntries([{ name: `pasted-vector-${items.length + 1}.svg`, rawSvg: trimmed }]);
    setPasteDraft('');
    setShowPasteBox(false);
  }, [pasteDraft, items.length, addSvgEntries]);

  const handleRemoveItem = (id: string) => {
    setItems((prev) => {
      const next = prev.filter((it) => it.id !== id);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  // Safe Blob URL for previewing SVG inside <img> (blocks any inline scripts/handlers)
  const previewSvgString = useMemo(() => {
    if (!activeItem?.result) return null;
    const base =
      viewStage === 'before'
        ? activeItem.result.sanitizedInputSvg
        : activeItem.result.outputSvg;
    return wireframe ? buildWireframeSvg(base) : base;
  }, [activeItem, viewStage, wireframe]);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!previewSvgString) {
      setPreviewUrl(null);
      return;
    }
    const url = makeBlobUrl(previewSvgString);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [previewSvgString]);

  const codeOutput = useMemo(() => {
    const cleanSvg = activeItem?.result?.outputSvg;
    if (!cleanSvg) return '';
    if (codeTab === 'svg') return cleanSvg;
    if (codeTab === 'jsx') return svgToReactJsx(cleanSvg, jsxName || 'SvgIcon');
    return svgToCssBackgroundSnippet(cleanSvg);
  }, [activeItem, codeTab, jsxName]);

  const cssRawUri = useMemo(() => {
    const cleanSvg = activeItem?.result?.outputSvg;
    return cleanSvg ? svgToCssDataUri(cleanSvg) : '';
  }, [activeItem]);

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

  const handleDownloadSingle = () => {
    if (!activeItem?.result) return;
    const blob = new Blob([activeItem.result.outputSvg], {
      type: 'image/svg+xml;charset=utf-8',
    });
    downloadBlob(blob, `${stripExt(activeItem.name)}.min.svg`);
  };

  const handleDownloadZip = async () => {
    const ready = items.filter((it) => it.result?.outputSvg);
    if (ready.length === 0) return;
    setZipping(true);
    try {
      const zip = new JSZip();
      const used = new Set<string>();
      for (const item of ready) {
        let base = stripExt(item.name);
        let candidate = `${base}.min.svg`;
        let counter = 2;
        while (used.has(candidate.toLowerCase())) {
          candidate = `${base}-${counter}.min.svg`;
          counter += 1;
        }
        used.add(candidate.toLowerCase());
        zip.file(candidate, item.result!.outputSvg);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(blob, 'pigture-clean-svgs.zip');
    } finally {
      setZipping(false);
    }
  };

  const toggleOption = (key: keyof SvgOptimizeOptions) => {
    setOptions((prev) => ({
      ...prev,
      [key]: typeof prev[key] === 'boolean' ? !prev[key] : prev[key],
    }));
  };

  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".svg,image/svg+xml"
      multiple
      className="hidden"
      onChange={(e) => {
        handleFiles(e.target.files);
        e.target.value = '';
      }}
    />
  );

  // Empty Dropzone State
  if (items.length === 0) {
    return (
      <div className="space-y-4">
        {hiddenFileInput}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`comic-card relative flex flex-col items-center justify-center p-7 text-center transition-colors md:p-10 ${
            dragging ? 'bg-[#FFE4F0] ring-4 ring-[#FF5470]' : 'bg-[#FFF9F2]'
          }`}
        >
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border-[3px] border-[#3B1F16] bg-[#FFB8D9] shadow-[3px_3px_0_#3B1F16]">
            <FileCode2 className="h-7 w-7 text-[#3B1F16]" />
          </div>

          <p className="font-display text-lg font-bold text-[#3B1F16] md:text-xl">
            Drop one or more SVG files right here!
          </p>
          <p className="mt-1 max-w-lg text-sm font-semibold text-[#6B4436]">
            Clean up messy Figma, Illustrator, or Inkscape icons, shrink file sizes, strip unsafe scripts, and export clean SVG, React JSX, or CSS — 100% private on your device.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="comic-btn comic-btn-primary text-sm"
            >
              <Upload className="h-4 w-4" />
              Pick SVG File(s)
            </button>

            <button
              type="button"
              onClick={handleLoadSample}
              className="comic-btn comic-btn-yellow text-sm"
            >
              <Sparkles className="h-4 w-4" />
              Try Messy Sample SVG
            </button>

            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="comic-btn comic-btn-white text-sm"
            >
              <Code2 className="h-4 w-4" />
              Paste SVG Code
            </button>
          </div>

          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border-2 border-[#3B1F16] bg-[#DCFCE7] px-3 py-1 text-xs font-bold text-[#14532D]">
            <ShieldCheck className="h-3.5 w-3.5" />
            100% Private on Your Device • Auto-Blocks Unsafe Scripts
          </div>

          {uploadError && (
            <p className="mt-3 rounded-xl border-2 border-[#3B1F16] bg-[#FEE2E2] px-3 py-1.5 text-xs font-bold text-[#991B1B]">
              {uploadError}
            </p>
          )}
        </div>

        {showPasteBox && (
          <div className="comic-card bg-white p-5">
            <label className="block font-display text-sm font-extrabold text-[#3B1F16]">
              Paste your &lt;svg&gt;...&lt;/svg&gt; code here
            </label>
            <textarea
              value={pasteDraft}
              onChange={(e) => setPasteDraft(e.target.value)}
              rows={6}
              placeholder='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">...</svg>'
              className="comic-input mt-2 w-full max-w-full font-mono text-xs"
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handlePasteSubmit}
                className="comic-btn comic-btn-primary text-xs"
              >
                Clean Pasted SVG
              </button>
              <button
                type="button"
                onClick={() => setShowPasteBox(false)}
                className="comic-btn comic-btn-white text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const res = activeItem?.result;
  const backdropClass =
    backdrop === 'checker'
      ? 'checkerboard-bg'
      : backdrop === 'light'
        ? 'bg-white'
        : 'bg-[#1F1724]';

  return (
    <div className="space-y-5" data-svg-optimizer-workspace>
      {hiddenFileInput}

      {/* Top Action & Savings Summary Bar */}
      <div className="comic-card-pink flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {res && (
              <span
                data-svg-savings-pill
                className="comic-pill bg-[#57CC99] text-xs font-extrabold text-[#3B1F16]"
              >
                {res.bytesSaved >= 0
                  ? `Shrunk ${res.percentSaved.toFixed(1)}% • ${formatBytes(res.beforeStats.bytes)} → ${formatBytes(res.afterStats.bytes)}`
                  : `Size: ${formatBytes(res.afterStats.bytes)}`}
              </span>
            )}
            {res?.gzipAfterBytes !== undefined && res.gzipBeforeBytes !== undefined && (
              <span className="comic-pill bg-[#FFF9F2] text-xs text-[#3B1F16]">
                Gzip: {formatBytes(res.gzipBeforeBytes)} → {formatBytes(res.gzipAfterBytes)}
              </span>
            )}
            {res && (
              <span
                className={`comic-pill text-xs ${
                  res.threatsRemoved > 0
                    ? 'bg-[#FFD23F] text-[#3B1F16]'
                    : 'bg-[#DCFCE7] text-[#14532D]'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                {res.threatsRemoved > 0
                  ? `Scrubbed ${res.threatsRemoved} unsafe item${res.threatsRemoved === 1 ? '' : 's'}!`
                  : 'Safe • 0 scripts'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Add SVG(s)
            </button>
            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
            >
              <Code2 className="h-3.5 w-3.5" />
              Paste SVG
            </button>
            <button
              type="button"
              onClick={() => {
                setItems([]);
                setActiveId(null);
              }}
              className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
            >
              Clear All
            </button>
          </div>
        </div>

        {/* Batch File Pills when multiple SVGs are loaded */}
        {items.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 border-t-2 border-[#3B1F16]/15 pt-2.5">
            {items.map((item) => {
              const isSelected = item.id === activeItem?.id;
              return (
                <div
                  key={item.id}
                  className={`inline-flex max-w-full items-center gap-1.5 rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-xs font-bold ${
                    isSelected ? 'bg-[#FFD23F] text-[#3B1F16]' : 'bg-white text-[#5C3629]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveId(item.id)}
                    className="max-w-[160px] cursor-pointer truncate text-left"
                  >
                    {item.name}
                    {item.result ? ` (-${item.result.percentSaved.toFixed(0)}%)` : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(item.id)}
                    aria-label={`Remove ${item.name}`}
                    className="cursor-pointer rounded p-0.5 hover:bg-[#FFE4F0]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {uploadError && (
          <p className="rounded-xl border-2 border-[#3B1F16] bg-[#FEE2E2] px-3 py-1.5 text-xs font-bold text-[#991B1B]">
            {uploadError}
          </p>
        )}
      </div>

      {/* Inline Paste Drawer */}
      {showPasteBox && (
        <div className="comic-card bg-white p-4">
          <label className="block font-display text-sm font-extrabold text-[#3B1F16]">
            Paste another &lt;svg&gt;...&lt;/svg&gt; snippet
          </label>
          <textarea
            value={pasteDraft}
            onChange={(e) => setPasteDraft(e.target.value)}
            rows={5}
            placeholder='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">...</svg>'
            className="comic-input mt-2 w-full max-w-full font-mono text-xs"
          />
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handlePasteSubmit}
              className="comic-btn comic-btn-primary text-xs"
            >
              Add &amp; Clean SVG
            </button>
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              className="comic-btn comic-btn-white text-xs"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Main Responsive Workspace Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Visual Preview + Code Export */}
        <div className="min-w-0 space-y-5 lg:col-span-7">
          {/* Visual Comparator Stage */}
          <div className="comic-card bg-white p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              {/* Before / After Toggle */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewStage('after')}
                  className={`comic-btn px-3 py-1.5 text-xs ${
                    viewStage === 'after' ? 'comic-btn-primary' : 'comic-btn-white'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Cleaned (After)
                </button>
                <button
                  type="button"
                  onClick={() => setViewStage('before')}
                  className={`comic-btn px-3 py-1.5 text-xs ${
                    viewStage === 'before' ? 'comic-btn-yellow' : 'comic-btn-white'
                  }`}
                >
                  Original (Before)
                </button>
              </div>

              {/* Backdrop & Wireframe Controls */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(['checker', 'light', 'dark'] as BackdropMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setBackdrop(mode)}
                    className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-xs font-extrabold capitalize transition-colors ${
                      backdrop === mode
                        ? 'bg-[#38BDF8] text-[#3B1F16]'
                        : 'bg-[#FFF9F2] text-[#5C3629] hover:bg-[#FFE4F0]'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setWireframe((w) => !w)}
                  aria-pressed={wireframe}
                  className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-xs font-extrabold transition-colors ${
                    wireframe
                      ? 'bg-[#FF5470] text-white'
                      : 'bg-[#FFF9F2] text-[#3B1F16] hover:bg-[#FFE4F0]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <Layers className="h-3.5 w-3.5" />
                    Wireframe Paths
                  </span>
                </button>
              </div>
            </div>

            {/* Preview Frame */}
            <div
              className={`relative flex min-h-[260px] w-full max-w-full items-center justify-center overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16] p-6 sm:min-h-[320px] ${backdropClass}`}
            >
              {activeItem?.error ? (
                <p className="rounded-xl border-2 border-[#3B1F16] bg-[#FEE2E2] px-4 py-2 text-xs font-bold text-[#991B1B]">
                  {activeItem.error}
                </p>
              ) : previewUrl ? (
                <img
                  src={previewUrl}
                  alt={
                    wireframe
                      ? `${activeItem?.name} wireframe vector paths preview`
                      : `${activeItem?.name} ${viewStage} preview`
                  }
                  className="max-h-[280px] max-w-full object-contain"
                />
              ) : (
                <p className="text-xs font-bold text-[#6B4436]">Cleaning SVG...</p>
              )}

              {/* Subtle status chip inside stage */}
              {res && (
                <span className="absolute right-2.5 bottom-2.5 rounded-full border-2 border-[#3B1F16] bg-[#FFF9F2]/95 px-2.5 py-0.5 text-[11px] font-extrabold text-[#3B1F16]">
                  {wireframe
                    ? 'Wireframe Inspector'
                    : viewStage === 'after'
                      ? `Cleaned • ${formatBytes(res.afterStats.bytes)}`
                      : `Original • ${formatBytes(res.beforeStats.bytes)}`}
                </span>
              )}
            </div>

            {/* Quick viewBox / element line */}
            {res && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#5C3629]">
                <span className="truncate">
                  File: <strong className="text-[#3B1F16]">{activeItem.name}</strong>
                </span>
                <span>
                  viewBox:{' '}
                  <strong className="text-[#3B1F16]">
                    {res.afterStats.viewBox ?? 'None'}
                  </strong>
                </span>
              </div>
            )}
          </div>

          {/* Copy & Export Card */}
          {res && (
            <div className="comic-card bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCodeTab('svg')}
                    className={`comic-btn px-3 py-1.5 text-xs ${
                      codeTab === 'svg' ? 'comic-btn-pink' : 'comic-btn-white'
                    }`}
                  >
                    Clean SVG
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeTab('jsx')}
                    className={`comic-btn px-3 py-1.5 text-xs ${
                      codeTab === 'jsx' ? 'comic-btn-pink' : 'comic-btn-white'
                    }`}
                  >
                    React JSX
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeTab('css')}
                    className={`comic-btn px-3 py-1.5 text-xs ${
                      codeTab === 'css' ? 'comic-btn-pink' : 'comic-btn-white'
                    }`}
                  >
                    CSS Data URI
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(codeOutput, codeTab)}
                    className="comic-btn comic-btn-yellow px-3 py-1.5 text-xs"
                  >
                    {copiedKey === codeTab ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy {codeTab === 'svg' ? 'SVG' : codeTab === 'jsx' ? 'JSX' : 'CSS'}
                      </>
                    )}
                  </button>
                  {codeTab === 'css' && (
                    <button
                      type="button"
                      onClick={() => copyText(cssRawUri, 'css-uri')}
                      className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
                    >
                      {copiedKey === 'css-uri' ? 'Copied URI!' : 'Copy Raw URI'}
                    </button>
                  )}
                </div>
              </div>

              {codeTab === 'jsx' && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className="text-xs font-extrabold text-[#3B1F16]">Component Name:</label>
                  <input
                    type="text"
                    value={jsxName}
                    onChange={(e) => setJsxName(e.target.value)}
                    className="comic-input min-w-0 flex-1 py-1 text-xs sm:max-w-xs"
                    placeholder="PiggyIcon"
                  />
                </div>
              )}

              <pre className="mt-3 max-h-56 w-full max-w-full overflow-auto rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3 font-mono text-[11px] leading-relaxed break-all whitespace-pre-wrap text-[#3B1F16]">
                {codeOutput}
              </pre>

              {/* Download Actions */}
              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleDownloadSingle}
                  className="comic-btn comic-btn-primary text-sm"
                >
                  <Download className="h-4 w-4" />
                  Download Clean .SVG
                </button>
                <button
                  type="button"
                  onClick={handleDownloadZip}
                  disabled={zipping}
                  className="comic-btn comic-btn-green text-sm"
                >
                  <Archive className="h-4 w-4" />
                  {zipping
                    ? 'Packing ZIP...'
                    : items.length > 1
                      ? `Download All ${items.length} SVGs (ZIP)`
                      : 'Download as ZIP'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Cleanup Controls & Telemetry */}
        <div className="min-w-0 space-y-5 lg:col-span-5">
          {/* Precision & Toggles Card */}
          <div className="comic-card bg-white p-4 sm:p-5">
            <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
              Cleanup Controls
            </h2>
            <p className="mt-0.5 text-xs font-semibold text-[#6B4436]">
              Flip any switch to see your SVG shrink live without losing crispness.
            </p>

            {/* Decimal Precision Selector */}
            <div className="mt-4 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display text-sm font-bold text-[#3B1F16]">
                  Number Precision (Decimals)
                </span>
                <span className="rounded-full border-2 border-[#3B1F16] bg-[#FFD23F] px-2.5 py-0.5 text-xs font-extrabold text-[#3B1F16]">
                  {options.floatPrecision} {options.floatPrecision === 1 ? 'digit' : 'digits'}
                </span>
              </div>
              <p className="mt-1 text-[11px] font-semibold text-[#6B4436]">
                Lower numbers make tiny files (2 is the sweet spot for sharp icons).
              </p>
              <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                {[0, 1, 2, 3, 4].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setOptions((prev) => ({ ...prev, floatPrecision: p }))}
                    className={`rounded-xl border-2 border-[#3B1F16] py-1.5 font-display text-xs font-extrabold transition-colors ${
                      options.floatPrecision === p
                        ? 'bg-[#FF5470] text-white shadow-[2px_2px_0_#3B1F16]'
                        : 'bg-white text-[#3B1F16] hover:bg-[#FFE4F0]'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {/* Safe Switches */}
            <div className="mt-3 space-y-2">
              {(
                [
                  [
                    'stripMetadata',
                    'Strip Editor Bloat & Comments',
                    'Removes comments, Figma/Inkscape tags & metadata',
                  ],
                  [
                    'removeHiddenLayers',
                    'Remove Hidden & Empty Layers',
                    'Deletes display="none" guides & blank groups',
                  ],
                  [
                    'removeUnusedDefs',
                    'Clean Unused Gradients & Filters',
                    'Strips leftover <defs> & shrinks IDs',
                  ],
                  [
                    'collapseGroups',
                    'Merge Extra Wrapper Groups',
                    'Flattens nested <g> folders & combines paths',
                  ],
                  [
                    'minifyColors',
                    'Shorten Color Codes',
                    'Turns long rgb(...) values into short #hex',
                  ],
                  [
                    'keepViewBox',
                    'Keep Responsive Scaling (viewBox)',
                    'Recommended ON so icons scale cleanly anywhere',
                  ],
                  [
                    'sanitizeSecurity',
                    'Block Unsafe Scripts (XSS Shield)',
                    'Strips <script>, on* handlers & javascript: links',
                  ],
                ] as const
              ).map(([key, label, hint]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-start gap-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3 transition-colors hover:bg-[#FFF0F6]"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(options[key])}
                    onChange={() => toggleOption(key)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#FF5470]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-display text-xs font-extrabold text-[#3B1F16] sm:text-sm">
                      {label}
                    </span>
                    <span className="block text-[11px] font-semibold text-[#6B4436]">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Telemetry Breakdown Card */}
          {res && (
            <div className="comic-card-yellow p-4 sm:p-5">
              <h3 className="font-display text-base font-extrabold text-[#3B1F16]">
                Before → After Stats
              </h3>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <div className="min-w-0 rounded-2xl border-2 border-[#3B1F16] bg-white p-3">
                  <p className="text-[11px] font-extrabold uppercase text-[#FF5470]">File Size</p>
                  <p className="mt-0.5 font-display text-sm font-extrabold text-[#3B1F16]">
                    {formatBytes(res.beforeStats.bytes)} → {formatBytes(res.afterStats.bytes)}
                  </p>
                </div>
                <div className="min-w-0 rounded-2xl border-2 border-[#3B1F16] bg-white p-3">
                  <p className="text-[11px] font-extrabold uppercase text-[#FF5470]">Gzipped</p>
                  <p className="mt-0.5 font-display text-sm font-extrabold text-[#3B1F16]">
                    {res.gzipBeforeBytes !== undefined && res.gzipAfterBytes !== undefined
                      ? `${formatBytes(res.gzipBeforeBytes)} → ${formatBytes(res.gzipAfterBytes)}`
                      : 'Measuring...'}
                  </p>
                </div>
                <div className="min-w-0 rounded-2xl border-2 border-[#3B1F16] bg-white p-3">
                  <p className="text-[11px] font-extrabold uppercase text-[#FF5470]">Elements</p>
                  <p className="mt-0.5 font-display text-sm font-extrabold text-[#3B1F16]">
                    {res.beforeStats.elements} → {res.afterStats.elements}
                  </p>
                </div>
                <div className="min-w-0 rounded-2xl border-2 border-[#3B1F16] bg-white p-3">
                  <p className="text-[11px] font-extrabold uppercase text-[#FF5470]">
                    Path Commands
                  </p>
                  <p className="mt-0.5 font-display text-sm font-extrabold text-[#3B1F16]">
                    {res.beforeStats.pathCommands} → {res.afterStats.pathCommands}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Collapsible Live Raw SVG Editor */}
          {activeItem && (
            <details className="comic-card bg-white p-4">
              <summary className="cursor-pointer font-display text-sm font-extrabold text-[#3B1F16]">
                Edit Raw SVG Source ▾
              </summary>
              <textarea
                value={activeItem.rawSvg}
                onChange={(e) => {
                  const val = e.target.value;
                  setItems((prev) =>
                    prev.map((it) => (it.id === activeItem.id ? { ...it, rawSvg: val } : it))
                  );
                }}
                rows={7}
                className="comic-input mt-2.5 w-full max-w-full font-mono text-[11px]"
              />
            </details>
          )}
        </div>
      </div>
    </div>
  );
};
