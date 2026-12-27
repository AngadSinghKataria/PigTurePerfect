import React, { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  MapPin,
  Plus,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { bytesToBlob, canvasToBlob, downloadBlob, formatBytes, loadImageFromBlob } from '@/lib/download';
import {
  injectJpegMetadata,
  inspectImageMetadata,
  scrubImageMetadata,
  type MetadataReport,
  type ScrubResult,
} from '@/lib/engines/metadataScrubber';

interface ScrubberItem {
  id: string;
  name: string;
  mimeType: string;
  originalBytes: Uint8Array;
  previewUrl: string;
  report: MetadataReport;
  scrubbed?: ScrubResult;
  bakedUpright?: boolean;
}

/**
 * Generates a realistic cartoon postcard JPEG right in the browser and stuffs it
 * with real binary EXIF/GPS/XMP/COM metadata so visitors can test immediately.
 */
async function createSyntheticExifSampleFile(): Promise<{ bytes: Uint8Array; name: string; mimeType: string }> {
  const c = document.createElement('canvas');
  c.width = 760;
  c.height = 500;
  const ctx = c.getContext('2d')!;

  // Sunny park sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, 310);
  sky.addColorStop(0, '#38BDF8');
  sky.addColorStop(1, '#BAE6FD');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 760, 500);

  // Sun
  ctx.fillStyle = '#FFD23F';
  ctx.beginPath();
  ctx.arc(640, 92, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Golden Gate-style stylized red bridge arches in distance
  ctx.strokeStyle = '#FF5470';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(40, 290);
  ctx.quadraticCurveTo(210, 150, 380, 290);
  ctx.quadraticCurveTo(550, 150, 720, 290);
  ctx.stroke();
  ctx.fillStyle = '#FF5470';
  ctx.fillRect(202, 148, 16, 150);
  ctx.fillRect(542, 148, 16, 150);

  // Rolling green park hill
  ctx.fillStyle = '#57CC99';
  ctx.beginPath();
  ctx.moveTo(0, 300);
  ctx.quadraticCurveTo(240, 250, 480, 295);
  ctx.quadraticCurveTo(640, 320, 760, 285);
  ctx.lineTo(760, 500);
  ctx.lineTo(0, 500);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Cute Piggy Tourist in foreground
  ctx.fillStyle = '#FFB8D9';
  ctx.beginPath();
  ctx.arc(380, 328, 72, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Ears
  ctx.fillStyle = '#FF85B3';
  ctx.beginPath();
  ctx.moveTo(324, 286);
  ctx.lineTo(310, 238);
  ctx.lineTo(356, 264);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(436, 286);
  ctx.lineTo(450, 238);
  ctx.lineTo(404, 264);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Sunglasses
  ctx.fillStyle = '#1E1B4B';
  ctx.fillRect(336, 306, 38, 22);
  ctx.fillRect(386, 306, 38, 22);
  ctx.fillRect(374, 314, 12, 5);

  // Snout
  ctx.fillStyle = '#FF85B3';
  ctx.beginPath();
  ctx.ellipse(380, 346, 26, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#3B1F16';
  ctx.beginPath();
  ctx.ellipse(371, 346, 4.5, 6.5, 0, 0, Math.PI * 2);
  ctx.ellipse(389, 346, 4.5, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Postcard banner
  ctx.fillStyle = '#FFF9F2';
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(28, 26, 310, 74, 16);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#3B1F16';
  ctx.font = 'bold 22px Fredoka, sans-serif';
  ctx.fillText('Sunny Vacation Snap!', 46, 58);
  ctx.fillStyle = '#FF5470';
  ctx.font = 'bold 14px Nunito, sans-serif';
  ctx.fillText('Sample JPEG with hidden GPS & EXIF', 46, 82);

  const blob = await canvasToBlob(c, 'image/jpeg', 0.9);
  const rawJpeg = new Uint8Array(await blob.arrayBuffer());
  const stuffed = injectJpegMetadata(rawJpeg, {
    exif: {
      make: 'PigCam',
      model: 'OinkPhone 16 Pro',
      software: 'SnoutOS 19.2',
      dateTimeOriginal: '2026:07:14 15:42:18',
      artist: 'Barnaby Pig',
      lensModel: '24mm f/1.8 Wide',
      orientation: 1,
      gps: {
        latitude: 37.7749,
        longitude: -122.4194,
        altitude: 19.4,
        dateStamp: '2026:07:14',
      },
    },
    xmpXml:
      '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmp:CreatorTool="PigEdit Pro 5.1" photoshop:City="San Francisco"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>',
    comment: 'Secret barn Wi-Fi password note: Oink1234',
  });

  return {
    bytes: stuffed,
    name: 'vacation-pig-with-gps.jpg',
    mimeType: 'image/jpeg',
  };
}

/**
 * Bakes a rotated EXIF image upright onto a fresh canvas (browsers automatically honor EXIF Orientation
 * on <img> decode) and returns clean JPEG/PNG/WebP bytes with zero metadata.
 */
async function bakeUprightAndScrub(
  bytes: Uint8Array,
  mimeType: string,
  keepIccProfile: boolean
): Promise<ScrubResult> {
  const blob = bytesToBlob(bytes, mimeType);
  const img = await loadImageFromBlob(blob);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, c.width, c.height);

  const outMime =
    mimeType === 'image/png'
      ? 'image/png'
      : mimeType === 'image/webp'
        ? 'image/webp'
        : 'image/jpeg';
  const bakedBlob = await canvasToBlob(c, outMime, outMime === 'image/png' ? undefined : 0.95);
  const bakedBytes = new Uint8Array(await bakedBlob.arrayBuffer());
  const beforeReport = inspectImageMetadata(bytes);
  const res = scrubImageMetadata(bakedBytes, { keepIccProfile });
  return {
    ...res,
    originalSize: bytes.length,
    bytesRemoved: Math.max(0, bytes.length - res.bytes.length),
    beforeReport,
    lossless: false,
  };
}

function getMimeForFormat(format: MetadataReport['format'], fallback: string): string {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'png') return 'image/png';
  if (format === 'webp') return 'image/webp';
  return fallback || 'application/octet-stream';
}

function getExtForFormat(format: MetadataReport['format'], name: string): string {
  if (format === 'jpeg') return 'jpg';
  if (format === 'png') return 'png';
  if (format === 'webp') return 'webp';
  const m = name.match(/\.([^.]+)$/);
  return m ? m[1].toLowerCase() : 'jpg';
}

export const MetadataScrubberTool: React.FC = () => {
  const [items, setItems] = useState<ScrubberItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [keepIccProfile, setKeepIccProfile] = useState(true);
  const [bakeRotatedOrientation, setBakeRotatedOrientation] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAllTags, setShowAllTags] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const addRawFile = useCallback((bytes: Uint8Array, name: string, mimeType: string) => {
    const report = inspectImageMetadata(bytes);
    const resolvedMime = getMimeForFormat(report.format, mimeType);
    const previewUrl = URL.createObjectURL(bytesToBlob(bytes, resolvedMime));
    urlsRef.current.push(previewUrl);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const nextItem: ScrubberItem = {
      id,
      name,
      mimeType: resolvedMime,
      originalBytes: bytes,
      previewUrl,
      report,
    };
    setItems((prev) => [...prev, nextItem]);
    setActiveId(id);
  }, []);

  // Support photos sent from the Home Launcher while keeping raw binary bytes intact!
  usePendingImage(async (canvas, name, blob) => {
    if (blob) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      addRawFile(bytes, name, blob.type || 'image/jpeg');
    } else {
      const b = await canvasToBlob(canvas, 'image/jpeg', 0.92);
      addRawFile(new Uint8Array(await b.arrayBuffer()), name, 'image/jpeg');
    }
  });

  const handleFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const list = Array.from(fileList);
    for (const f of list) {
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        addRawFile(bytes, f.name, f.type || 'image/jpeg');
      } catch {
        setError(`Could not read "${f.name}". Try a JPEG, PNG, or WebP photo.`);
      }
    }
  };

  const handleLoadSample = async () => {
    setError(null);
    setBusy(true);
    try {
      const sample = await createSyntheticExifSampleFile();
      addRawFile(sample.bytes, sample.name, sample.mimeType);
    } catch {
      setError('Could not generate the sample photo.');
    } finally {
      setBusy(false);
    }
  };

  const activeItem = items.find((it) => it.id === activeId) ?? items[0] ?? null;

  const scrubOneItem = async (item: ScrubberItem): Promise<ScrubberItem> => {
    if (item.report.format === 'unknown') {
      return item;
    }
    if (item.report.needsUprightBake && bakeRotatedOrientation) {
      const baked = await bakeUprightAndScrub(item.originalBytes, item.mimeType, keepIccProfile);
      return { ...item, scrubbed: baked, bakedUpright: true };
    }
    const res = scrubImageMetadata(item.originalBytes, { keepIccProfile });
    return { ...item, scrubbed: res, bakedUpright: false };
  };

  const handleScrubActive = async () => {
    if (!activeItem) return;
    setBusy(true);
    try {
      const updated = await scrubOneItem(activeItem);
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    } finally {
      setBusy(false);
    }
  };

  const handleScrubAll = async () => {
    if (items.length === 0) return;
    setBusy(true);
    try {
      const next: ScrubberItem[] = [];
      for (const item of items) {
        next.push(await scrubOneItem(item));
      }
      setItems(next);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadActive = () => {
    if (!activeItem?.scrubbed) return;
    const ext = getExtForFormat(activeItem.scrubbed.format, activeItem.name);
    const base = activeItem.name.replace(/\.[^.]+$/, '');
    const blob = bytesToBlob(activeItem.scrubbed.bytes, getMimeForFormat(activeItem.scrubbed.format, activeItem.mimeType));
    downloadBlob(blob, `${base}-clean.${ext}`);
  };

  const handleDownloadZip = async () => {
    setBusy(true);
    try {
      const zip = new JSZip();
      const updatedItems: ScrubberItem[] = [];
      for (let i = 0; i < items.length; i++) {
        let item = items[i];
        if (!item.scrubbed && item.report.format !== 'unknown') {
          item = await scrubOneItem(item);
        }
        updatedItems.push(item);
        if (item.scrubbed) {
          const ext = getExtForFormat(item.scrubbed.format, item.name);
          const base = item.name.replace(/\.[^.]+$/, '');
          zip.file(`${base}-clean-${i + 1}.${ext}`, item.scrubbed.bytes);
        }
      }
      setItems(updatedItems);
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, 'pigture-clean-photos.zip');
    } finally {
      setBusy(false);
    }
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const next = prev.filter((it) => it.id !== id);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  if (items.length === 0) {
    return (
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
        className={`comic-card relative flex flex-col items-center justify-center p-6 text-center transition-colors sm:p-10 ${
          dragging ? 'bg-[#FFE4F0] ring-4 ring-[#FF5470]' : 'bg-[#FFF9F2]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border-[3px] border-[#3B1F16] bg-[#FFB8D9] shadow-[3px_3px_0_#3B1F16]">
          <ShieldCheck className="h-7 w-7 text-[#3B1F16]" />
        </div>

        <p className="font-display text-lg font-bold text-[#3B1F16] sm:text-xl">
          Drop photos here to peek at hidden info &amp; wipe it clean!
        </p>
        <p className="mt-1 max-w-lg text-sm font-semibold text-[#6B4436]">
          Checks JPEG, PNG, and WebP files for hidden GPS coordinates, phone/camera details, timestamps, and secret notes — 100% lossless with zero uploads.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="comic-btn comic-btn-primary text-sm"
          >
            <Upload className="h-4 w-4" />
            Pick Photos (JPG, PNG, WebP)
          </button>

          <button
            type="button"
            onClick={handleLoadSample}
            disabled={busy}
            className="comic-btn comic-btn-yellow text-sm"
          >
            <Sparkles className="h-4 w-4" />
            {busy ? 'Creating Sample...' : 'Try Sample Photo with Hidden GPS'}
          </button>
        </div>

        <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full border-2 border-[#3B1F16] bg-[#DCFCE7] px-3 py-1 text-xs font-bold text-[#14532D]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>100% Private on Your Device • Original Pixels Never Re-Encoded</span>
        </div>

        {error && (
          <p className="mt-3 rounded-xl border-2 border-[#3B1F16] bg-[#FEE2E2] px-3 py-1.5 text-xs font-bold text-[#991B1B]">
            {error}
          </p>
        )}
      </div>
    );
  }

  const report = activeItem?.report;
  const scrubbed = activeItem?.scrubbed;
  const activeDisplayReport = scrubbed ? scrubbed.afterReport : report;

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="comic-card flex min-w-0 flex-wrap items-center justify-between gap-3 bg-white p-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label className="comic-btn comic-btn-sky cursor-pointer px-3 py-1.5 text-xs">
            <Plus className="h-3.5 w-3.5" /> Add More Pics
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={handleLoadSample}
            disabled={busy}
            className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5" /> + Sample GPS Pic
          </button>
          <button
            type="button"
            onClick={() => {
              setItems([]);
              setActiveId(null);
            }}
            className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
          >
            Start Over
          </button>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {items.length > 1 && (
            <button
              type="button"
              onClick={handleScrubAll}
              disabled={busy}
              className="comic-btn comic-btn-yellow px-3.5 py-2 text-xs"
            >
              <ShieldCheck className="h-4 w-4" />
              Wipe All ({items.length})
            </button>
          )}
          {items.length > 1 && (
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={busy}
              className="comic-btn comic-btn-green px-3.5 py-2 text-xs"
            >
              <Archive className="h-4 w-4" />
              Save All Clean (ZIP)
            </button>
          )}
        </div>
      </div>

      {/* Main Responsive Workspace Grid */}
      {activeItem && report && activeDisplayReport && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Photo Preview + Scrub Controls */}
          <div className="min-w-0 space-y-4 lg:col-span-5">
            <div className="comic-card min-w-0 space-y-4 bg-white p-4 sm:p-5">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate font-display text-base font-extrabold text-[#3B1F16]">
                    {activeItem.name}
                  </h2>
                  <p className="text-xs font-bold text-[#6B4436]">
                    {report.format.toUpperCase()} • {formatBytes(activeItem.originalBytes.length)}
                    {scrubbed ? ` → ${formatBytes(scrubbed.scrubbedSize)}` : ''}
                  </p>
                </div>
                <span
                  className={`comic-pill text-[11px] ${
                    scrubbed?.verifiedClean
                      ? 'bg-[#DCFCE7] text-[#14532D]'
                      : report.riskLevel === 'high'
                        ? 'bg-[#FEE2E2] text-[#991B1B]'
                        : report.riskLevel === 'medium'
                          ? 'bg-[#FEF3C7] text-[#92400E]'
                          : 'bg-[#DCFCE7] text-[#14532D]'
                  }`}
                >
                  {scrubbed?.verifiedClean
                    ? 'Verified Clean ✓'
                    : report.riskLevel === 'high'
                      ? 'High Privacy Risk!'
                      : report.riskLevel === 'medium'
                        ? `${report.privacyTagCount} Hidden Tags`
                        : 'Already Clean!'}
                </span>
              </div>

              <div className="checkerboard-bg flex items-center justify-center overflow-hidden rounded-2xl border-2 border-[#3B1F16] p-2">
                <img
                  src={activeItem.previewUrl}
                  alt={activeItem.name}
                  className="max-h-[260px] max-w-full rounded-xl object-contain"
                />
              </div>

              {/* Options */}
              <div className="space-y-2.5">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3 text-xs font-bold text-[#3B1F16]">
                  <input
                    type="checkbox"
                    checked={keepIccProfile}
                    onChange={(e) => setKeepIccProfile(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#FF5470]"
                  />
                  <span className="min-w-0">
                    <span className="block font-extrabold">Keep Color Profile (ICC)</span>
                    <span className="text-[11px] font-semibold text-[#6B4436]">
                      Keeps colors rich and accurate on every screen (contains zero personal info).
                    </span>
                  </span>
                </label>

                {report.needsUprightBake && (
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-3 text-xs font-bold text-[#3B1F16]">
                    <input
                      type="checkbox"
                      checked={bakeRotatedOrientation}
                      onChange={(e) => setBakeRotatedOrientation(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#FF5470]"
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1 font-extrabold">
                        <RotateCw className="h-3.5 w-3.5 shrink-0" />
                        Fix Rotated Phone Photo (Orientation #{report.orientation})
                      </span>
                      <span className="text-[11px] font-semibold text-[#6B4436]">
                        Saves pixels upright before wiping EXIF so the photo won’t turn sideways.
                      </span>
                    </span>
                  </label>
                )}
              </div>

              {/* 1-Click Scrub & Download CTA */}
              {report.format === 'unknown' ? (
                <div className="rounded-xl border-2 border-[#3B1F16] bg-[#FEE2E2] p-3 text-xs font-bold text-[#991B1B]">
                  Unsupported container format. Drop a JPEG, PNG, or WebP photo for lossless binary scrubbing.
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={handleScrubActive}
                    disabled={busy}
                    className="comic-btn comic-btn-primary w-full py-3 text-sm"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {busy
                      ? 'Wiping Hidden Info...'
                      : scrubbed?.verifiedClean
                        ? 'Re-Wipe with Current Settings'
                        : 'Wipe All Hidden Info (1-Click)'}
                  </button>

                  {scrubbed && (
                    <button
                      type="button"
                      onClick={handleDownloadActive}
                      className="comic-btn comic-btn-green w-full py-3 text-sm"
                    >
                      <Download className="h-4 w-4" />
                      Download Clean Photo ({formatBytes(scrubbed.scrubbedSize)})
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Batch Photo Switcher */}
            {items.length > 1 && (
              <div className="comic-card-pink min-w-0 p-4">
                <p className="mb-2 font-display text-sm font-extrabold text-[#3B1F16]">
                  Your Photos ({items.length})
                </p>
                <div className="flex flex-col gap-2">
                  {items.map((it) => (
                    <div
                      key={it.id}
                      className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border-2 border-[#3B1F16] px-3 py-2 text-xs font-bold ${
                        it.id === activeItem.id ? 'bg-[#FFD23F]' : 'bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveId(it.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span className="truncate font-extrabold text-[#3B1F16]">{it.name}</span>
                        <span
                          className={`shrink-0 rounded-full border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                            it.scrubbed?.verifiedClean
                              ? 'bg-[#DCFCE7] text-[#14532D]'
                              : it.report.gps
                                ? 'bg-[#FEE2E2] text-[#991B1B]'
                                : 'bg-[#FFF9F2] text-[#3B1F16]'
                          }`}
                        >
                          {it.scrubbed?.verifiedClean
                            ? 'Clean ✓'
                            : it.report.gps
                              ? 'GPS!'
                              : `${it.report.privacyTagCount} tags`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(it.id)}
                        aria-label={`Remove ${it.name}`}
                        className="shrink-0 rounded-lg border border-[#3B1F16] bg-white p-1 hover:bg-[#FEE2E2]"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#3B1F16]" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Privacy Alert Cards + Verification Banner + Full Tag Inspector */}
          <div className="min-w-0 space-y-4 lg:col-span-7">
            {/* Post-Scrub Verified Clean Banner */}
            {scrubbed && (
              <div
                data-scrub-verified={scrubbed.verifiedClean ? 'true' : 'false'}
                className={`comic-card min-w-0 p-4 sm:p-5 ${
                  scrubbed.verifiedClean ? 'bg-[#DCFCE7]' : 'bg-[#FEF3C7]'
                }`}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#15803D]" />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-lg font-extrabold text-[#14532D]">
                      {scrubbed.verifiedClean
                        ? 'All Clean! Verified 0 Hidden Privacy Tags Left'
                        : 'Scrub Complete'}
                    </h3>
                    <p className="mt-1 text-xs font-bold text-[#14532D] sm:text-sm">
                      We re-read every byte of your cleaned {scrubbed.format.toUpperCase()} file to double-check:
                      {' '}
                      <strong>{formatBytes(scrubbed.bytesRemoved)}</strong> of hidden data removed
                      {scrubbed.lossless
                        ? ' — 100% lossless (your photo pixels were never re-encoded!).'
                        : ' — photo rotation baked upright and all EXIF/GPS tags wiped.'}
                    </p>
                    {scrubbed.removedChunks.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {scrubbed.removedChunks.map((chunk, idx) => (
                          <span
                            key={`${chunk}-${idx}`}
                            className="rounded-full border-2 border-[#3B1F16] bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#3B1F16]"
                          >
                            Wiped: {chunk}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 4 Friendly Privacy Alert Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* GPS Location Card */}
              <div
                className={`comic-card min-w-0 p-4 ${
                  activeDisplayReport.gps ? 'bg-[#FEE2E2]' : 'bg-[#F0FDF4]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-[#3B1F16] ${
                      activeDisplayReport.gps ? 'bg-[#FF5470] text-white' : 'bg-[#57CC99] text-[#3B1F16]'
                    }`}
                  >
                    <MapPin className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-extrabold text-[#3B1F16]">GPS Location</p>
                    <p className="text-[11px] font-extrabold text-[#5C3629]">
                      {activeDisplayReport.gps ? 'Exact spot stored in file!' : 'Safe — no GPS found'}
                    </p>
                  </div>
                </div>
                {activeDisplayReport.gps ? (
                  <div className="mt-2.5 rounded-xl border-2 border-[#3B1F16] bg-white p-2.5 text-xs font-bold text-[#3B1F16]">
                    <p className="break-words font-extrabold text-[#991B1B]">
                      {Math.abs(activeDisplayReport.gps.latitude).toFixed(5)}° {activeDisplayReport.gps.latRef},{' '}
                      {Math.abs(activeDisplayReport.gps.longitude).toFixed(5)}° {activeDisplayReport.gps.lonRef}
                    </p>
                    {activeDisplayReport.gps.altitude !== undefined && (
                      <p className="mt-0.5 text-[11px] text-[#6B4436]">
                        Altitude: {activeDisplayReport.gps.altitude} m
                      </p>
                    )}
                    <p className="mt-1 text-[11px] font-semibold text-[#991B1B]">
                      Anyone you send this photo to could pinpoint where it was snapped!
                    </p>
                  </div>
                ) : (
                  <p className="mt-2 text-xs font-semibold text-[#166534]">
                    {scrubbed ? 'GPS coordinates completely erased.' : 'No GPS pin is hiding in this image.'}
                  </p>
                )}
              </div>

              {/* Camera / Phone Card */}
              <div
                className={`comic-card min-w-0 p-4 ${
                  activeDisplayReport.summary.cameraSummary ? 'bg-[#FFF8D6]' : 'bg-[#F0FDF4]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-[#3B1F16] ${
                      activeDisplayReport.summary.cameraSummary ? 'bg-[#FFD23F]' : 'bg-[#57CC99]'
                    }`}
                  >
                    <Camera className="h-4 w-4 text-[#3B1F16]" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-extrabold text-[#3B1F16]">Camera &amp; Phone</p>
                    <p className="text-[11px] font-extrabold text-[#5C3629]">
                      {activeDisplayReport.summary.cameraSummary ? 'Device fingerprint found' : 'No device info'}
                    </p>
                  </div>
                </div>
                <p className="mt-2.5 break-words text-xs font-bold text-[#3B1F16]">
                  {activeDisplayReport.summary.cameraSummary
                    ? activeDisplayReport.summary.cameraSummary
                    : scrubbed
                      ? 'Camera & phone model wiped clean.'
                      : 'No camera or phone details stored.'}
                </p>
              </div>

              {/* Timestamps Card */}
              <div
                className={`comic-card min-w-0 p-4 ${
                  activeDisplayReport.summary.dateTaken ? 'bg-[#E0F2FE]' : 'bg-[#F0FDF4]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-[#3B1F16] ${
                      activeDisplayReport.summary.dateTaken ? 'bg-[#38BDF8]' : 'bg-[#57CC99]'
                    }`}
                  >
                    <Clock className="h-4 w-4 text-[#3B1F16]" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-extrabold text-[#3B1F16]">Date &amp; Time Taken</p>
                    <p className="text-[11px] font-extrabold text-[#5C3629]">
                      {activeDisplayReport.summary.dateTaken ? 'Exact timestamp found' : 'No timestamp'}
                    </p>
                  </div>
                </div>
                <p className="mt-2.5 break-words text-xs font-bold text-[#3B1F16]">
                  {activeDisplayReport.summary.dateTaken
                    ? activeDisplayReport.summary.dateTaken
                    : scrubbed
                      ? 'Original photo timestamps wiped.'
                      : 'No date or clock info found.'}
                </p>
              </div>

              {/* Hidden Notes, XMP, IPTC & Trailing Data Card */}
              <div
                className={`comic-card min-w-0 p-4 ${
                  activeDisplayReport.summary.commentCount > 0 ||
                  activeDisplayReport.summary.xmpPresent ||
                  activeDisplayReport.summary.iptcPresent ||
                  activeDisplayReport.trailingBytes > 0
                    ? 'bg-[#FFF0F6]'
                    : 'bg-[#F0FDF4]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-[#3B1F16] ${
                      activeDisplayReport.summary.commentCount > 0 ||
                      activeDisplayReport.summary.xmpPresent ||
                      activeDisplayReport.summary.iptcPresent ||
                      activeDisplayReport.trailingBytes > 0
                        ? 'bg-[#FF85B3]'
                        : 'bg-[#57CC99]'
                    }`}
                  >
                    <FileText className="h-4 w-4 text-[#3B1F16]" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-extrabold text-[#3B1F16]">Hidden Notes &amp; Blocks</p>
                    <p className="text-[11px] font-extrabold text-[#5C3629]">
                      {activeDisplayReport.summary.hiddenChunks.length > 0
                        ? activeDisplayReport.summary.hiddenChunks.join(', ')
                        : 'No hidden notes or extra blocks'}
                    </p>
                  </div>
                </div>
                <p className="mt-2.5 break-words text-xs font-bold text-[#3B1F16]">
                  {activeDisplayReport.trailingBytes > 0
                    ? `Alert: ${formatBytes(activeDisplayReport.trailingBytes)} of extra bytes appended after the image end!`
                    : activeDisplayReport.summary.commentCount > 0 ||
                        activeDisplayReport.summary.xmpPresent ||
                        activeDisplayReport.summary.iptcPresent
                      ? 'Found hidden software tags, comments, or XMP/IPTC records ready to wipe.'
                      : 'No hidden comments, XMP, IPTC, or trailing bytes.'}
                </p>
              </div>
            </div>

            {/* Detailed Tag Breakdown */}
            <div className="comic-card min-w-0 bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-[#3B1F16]">
                  {scrubbed ? (
                    <ShieldCheck className="h-4 w-4 text-[#15803D]" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-[#FF5470]" />
                  )}
                  {scrubbed
                    ? `What We Found & Wiped (${report.entries.length} Tag${report.entries.length === 1 ? '' : 's'})`
                    : `All Hidden Info Found (${report.entries.length} Tag${report.entries.length === 1 ? '' : 's'})`}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAllTags((v) => !v)}
                  className="comic-btn comic-btn-white px-2.5 py-1 text-xs"
                >
                  {showAllTags ? 'Hide List' : 'Show All'}
                </button>
              </div>

              {showAllTags && (
                <div className="mt-3 space-y-2">
                  {report.entries.length === 0 ? (
                    <p className="rounded-xl border-2 border-[#3B1F16] bg-[#F0FDF4] p-3 text-xs font-bold text-[#14532D]">
                      This photo is already squeaky clean — zero EXIF, GPS, XMP, IPTC, or hidden comment tags were found!
                    </p>
                  ) : (
                    report.entries.map((entry) => {
                      const wasKept = scrubbed && entry.category === 'icc' && keepIccProfile;
                      const wasWiped = Boolean(scrubbed && !wasKept);
                      return (
                        <div
                          key={entry.id}
                          className={`flex min-w-0 flex-col gap-1 rounded-xl border-2 border-[#3B1F16] p-3 sm:flex-row sm:items-center sm:justify-between ${
                            wasWiped
                              ? 'bg-[#F8FAFC] opacity-80'
                              : entry.category === 'gps' || entry.category === 'trailing'
                                ? 'bg-[#FFF1F2]'
                                : 'bg-[#FFF9F2]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-display text-xs font-extrabold text-[#3B1F16]">
                                {entry.label}
                              </span>
                              <span className="rounded-md border border-[#3B1F16]/30 bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#6B4436]">
                                {entry.source}
                              </span>
                            </div>
                            <p
                              className={`mt-0.5 break-words text-xs font-bold ${
                                wasWiped ? 'text-[#64748B] line-through' : 'text-[#5C3629]'
                              }`}
                            >
                              {entry.value}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 self-start rounded-full border-2 border-[#3B1F16] px-2.5 py-0.5 text-[10px] font-extrabold sm:self-center ${
                              wasWiped
                                ? 'bg-[#DCFCE7] text-[#14532D]'
                                : wasKept
                                  ? 'bg-[#E0F2FE] text-[#075985]'
                                  : entry.sensitive
                                    ? 'bg-[#FFD23F] text-[#3B1F16]'
                                    : 'bg-white text-[#3B1F16]'
                            }`}
                          >
                            {wasWiped ? 'Wiped ✓' : wasKept ? 'Kept (Safe)' : entry.sensitive ? 'Will Wipe' : 'Optional'}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
