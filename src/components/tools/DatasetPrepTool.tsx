import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Copy,
  Crosshair,
  FileText,
  FolderPlus,
  Plus,
  Replace,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, formatBytes } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import {
  addTagToCaption,
  applyTriggerWord,
  assignBucket,
  buildMetadataJsonl,
  buildSequentialFilename,
  bulkFindReplaceCaption,
  computeDHash,
  computeFocalCropRect,
  dedupeTags,
  fileStem,
  findNearDuplicates,
  formatTags,
  parseTags,
  removeTagFromCaption,
  renderCroppedBucketBitmap,
  type BucketConfig,
  type BucketMode,
} from '@/lib/engines/datasetPrep';

interface DatasetItem {
  id: string;
  originalName: string;
  stem: string;
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
  thumbUrl: string;
  dHash: string;
  focalX: number;
  focalY: number;
  zoom: number;
  caption: string;
}

const BUCKET_PRESETS: Array<{
  id: string;
  label: string;
  sublabel: string;
  mode: BucketMode;
  baseResolution: 512 | 768 | 1024;
}> = [
  { id: 'sdxl-1024', label: 'SDXL / Flux', sublabel: '1024px Buckets', mode: 'sdxl-1024', baseResolution: 1024 },
  { id: 'sdxl-768', label: 'Mid-Res', sublabel: '768px Buckets', mode: 'sdxl-768', baseResolution: 768 },
  { id: 'sd15-512', label: 'SD 1.5', sublabel: '512px Buckets', mode: 'sd15-512', baseResolution: 512 },
  { id: 'square-1024', label: 'Square 1024', sublabel: '1024×1024 Only', mode: 'square', baseResolution: 1024 },
  { id: 'square-512', label: 'Square 512', sublabel: '512×512 Only', mode: 'square', baseResolution: 512 },
];

function drawSamplePig(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, hatColor: string) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Ears
  ctx.fillStyle = '#FF85B3';
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-54, -36);
  ctx.quadraticCurveTo(-78, -86, -24, -64);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(54, -36);
  ctx.quadraticCurveTo(78, -86, 24, -64);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.fillStyle = '#FFB8D9';
  ctx.beginPath();
  ctx.arc(0, 0, 72, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Rosy cheeks
  ctx.fillStyle = 'rgba(255, 84, 112, 0.35)';
  ctx.beginPath();
  ctx.ellipse(-44, 14, 14, 9, 0, 0, Math.PI * 2);
  ctx.ellipse(44, 14, 14, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes
  ctx.fillStyle = '#3B1F16';
  ctx.beginPath();
  ctx.arc(-26, -14, 9, 0, Math.PI * 2);
  ctx.arc(26, -14, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(-23, -17, 3, 0, Math.PI * 2);
  ctx.arc(29, -17, 3, 0, Math.PI * 2);
  ctx.fill();

  // Snout
  ctx.fillStyle = '#FF85B3';
  ctx.beginPath();
  ctx.ellipse(0, 16, 30, 21, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#3B1F16';
  ctx.beginPath();
  ctx.ellipse(-10, 16, 5.5, 8, 0, 0, Math.PI * 2);
  ctx.ellipse(10, 16, 5.5, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Smile
  ctx.beginPath();
  ctx.moveTo(-14, 44);
  ctx.quadraticCurveTo(0, 56, 14, 44);
  ctx.stroke();

  // Fun hat
  ctx.fillStyle = hatColor;
  ctx.beginPath();
  ctx.ellipse(0, -64, 54, 18, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function makeThumbDataUrl(src: HTMLCanvasElement, maxSide = 180): string {
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * scale));
  c.height = Math.max(1, Math.round(src.height * scale));
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.8);
  c.width = 0;
  c.height = 0;
  return url;
}

function buildDatasetItemFromCanvas(
  canvas: HTMLCanvasElement,
  originalName: string,
  caption = ''
): DatasetItem {
  const bmp = canvasToBitmap(canvas);
  const dHash = computeDHash(bmp);
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    originalName,
    stem: fileStem(originalName),
    width: canvas.width,
    height: canvas.height,
    canvas,
    thumbUrl: makeThumbDataUrl(canvas),
    dHash,
    focalX: 0.5,
    focalY: 0.5,
    zoom: 1,
    caption,
  };
}

function createSampleMiniDataset(): DatasetItem[] {
  // 1. Landscape 1152x768: Barn studio painter pig
  const c1 = document.createElement('canvas');
  c1.width = 1152;
  c1.height = 768;
  const ctx1 = c1.getContext('2d')!;
  const sky1 = ctx1.createLinearGradient(0, 0, 0, 768);
  sky1.addColorStop(0, '#7DD3FC');
  sky1.addColorStop(0.6, '#FEF3C7');
  sky1.addColorStop(1, '#86EFAC');
  ctx1.fillStyle = sky1;
  ctx1.fillRect(0, 0, 1152, 768);
  // Sun
  ctx1.fillStyle = '#FFD23F';
  ctx1.strokeStyle = '#3B1F16';
  ctx1.lineWidth = 6;
  ctx1.beginPath();
  ctx1.arc(170, 145, 70, 0, Math.PI * 2);
  ctx1.fill();
  ctx1.stroke();
  // Red Barn silhouette
  ctx1.fillStyle = '#FF5470';
  ctx1.fillRect(720, 290, 320, 280);
  ctx1.strokeRect(720, 290, 320, 280);
  ctx1.beginPath();
  ctx1.moveTo(690, 295);
  ctx1.lineTo(880, 155);
  ctx1.lineTo(1070, 295);
  ctx1.closePath();
  ctx1.fill();
  ctx1.stroke();
  // Rolling pasture
  ctx1.fillStyle = '#57CC99';
  ctx1.fillRect(0, 540, 1152, 228);
  ctx1.strokeRect(-4, 540, 1160, 240);
  drawSamplePig(ctx1, 410, 400, 1.85, '#FF5470');

  // 2. Portrait 768x1152: Sunflower garden piggy
  const c2 = document.createElement('canvas');
  c2.width = 768;
  c2.height = 1152;
  const ctx2 = c2.getContext('2d')!;
  const bg2 = ctx2.createLinearGradient(0, 0, 768, 1152);
  bg2.addColorStop(0, '#FDE68A');
  bg2.addColorStop(0.55, '#FBCFE8');
  bg2.addColorStop(1, '#A7F3D0');
  ctx2.fillStyle = bg2;
  ctx2.fillRect(0, 0, 768, 1152);
  // Stylized sunflowers in background
  for (const [fx, fy, r] of [
    [140, 280, 70],
    [620, 230, 82],
    [180, 890, 85],
    [590, 920, 75],
  ]) {
    ctx2.fillStyle = '#FFD23F';
    ctx2.strokeStyle = '#3B1F16';
    ctx2.lineWidth = 6;
    ctx2.beginPath();
    ctx2.arc(fx, fy, r, 0, Math.PI * 2);
    ctx2.fill();
    ctx2.stroke();
    ctx2.fillStyle = '#92400E';
    ctx2.beginPath();
    ctx2.arc(fx, fy, r * 0.45, 0, Math.PI * 2);
    ctx2.fill();
  }
  drawSamplePig(ctx2, 384, 560, 2.05, '#38BDF8');

  // 3. Square 640x640 (intentionally smaller to showcase live Low-Res >1.25x QA check at 1024px)
  const c3 = document.createElement('canvas');
  c3.width = 640;
  c3.height = 640;
  const ctx3 = c3.getContext('2d')!;
  const bg3 = ctx3.createRadialGradient(320, 260, 40, 320, 320, 420);
  bg3.addColorStop(0, '#FFFBEB');
  bg3.addColorStop(0.65, '#DDD6FE');
  bg3.addColorStop(1, '#A78BFA');
  ctx3.fillStyle = bg3;
  ctx3.fillRect(0, 0, 640, 640);
  // Cozy cafe counter
  ctx3.fillStyle = '#F59E0B';
  ctx3.strokeStyle = '#3B1F16';
  ctx3.lineWidth = 6;
  ctx3.fillRect(0, 470, 640, 170);
  ctx3.strokeRect(-4, 470, 648, 176);
  // Latte mug
  ctx3.fillStyle = '#FFFFFF';
  ctx3.fillRect(460, 385, 92, 95);
  ctx3.strokeRect(460, 385, 92, 95);
  drawSamplePig(ctx3, 275, 315, 1.55, '#FFD23F');

  return [
    buildDatasetItemFromCanvas(
      c1,
      'barn-studio-wide.png',
      'piggy_style, cartoon pink pig painter, red barn studio, sunny meadow, comic outlines'
    ),
    buildDatasetItemFromCanvas(
      c2,
      'sunflower-portrait.png',
      'piggy_style, cute pink pig portrait, sunflower garden, pastel sky, storybook art'
    ),
    buildDatasetItemFromCanvas(
      c3,
      'cafe-mug-square.png',
      'piggy_style, cozy cafe pig mascot, warm latte mug, lavender studio, sticker style'
    ),
  ];
}

export const DatasetPrepTool: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement>(null);

  const [items, setItems] = useState<DatasetItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Bucket settings
  const [presetId, setPresetId] = useState('sdxl-1024');
  const [divisibleBy, setDivisibleBy] = useState<64 | 32>(64);

  // Bulk caption bar state
  const [triggerWord, setTriggerWord] = useState('piggy_style');
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [newTagInput, setNewTagInput] = useState('');

  // Export state
  const [exportFormat, setExportFormat] = useState<'png' | 'jpg' | 'webp'>('png');
  const [filenamePrefix, setFilenamePrefix] = useState('');
  const [includeTxt, setIncludeTxt] = useState(true);
  const [includeJsonl, setIncludeJsonl] = useState(true);
  const [includeSummary, setIncludeSummary] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState({ done: 0, total: 0 });

  const dragCropRef = useRef(false);

  const activePreset = useMemo(
    () => BUCKET_PRESETS.find((p) => p.id === presetId) ?? BUCKET_PRESETS[0],
    [presetId]
  );

  const bucketConfig: BucketConfig = useMemo(
    () => ({
      mode: activePreset.mode,
      baseResolution: activePreset.baseResolution,
      divisibleBy,
    }),
    [activePreset, divisibleBy]
  );

  const loadSampleDataset = useCallback(() => {
    const sampleItems = createSampleMiniDataset();
    setItems(sampleItems);
    setSelectedId(sampleItems[0]?.id ?? null);
    setStatusMsg('Loaded 3-image sample mini-dataset (landscape, portrait & square)!');
  }, []);

  useEffect(() => {
    loadSampleDataset();
  }, [loadSampleDataset]);

  usePendingImage((canvas, name) => {
    const item = buildDatasetItemFromCanvas(canvas, name, '');
    setItems([item]);
    setSelectedId(item.id);
    setStatusMsg(`Loaded ${name} from launcher.`);
  });

  const handleBatchFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const txtFiles = files.filter((f) => f.name.toLowerCase().endsWith('.txt'));
    const imgFiles = files.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)
    );

    // Read all .txt caption sidecars keyed by lowercase filename stem
    const captionMap = new Map<string, string>();
    for (const tf of txtFiles) {
      try {
        const text = await tf.text();
        captionMap.set(fileStem(tf.name), text.trim());
      } catch {
        // ignore unreadable txt file
      }
    }

    const addedItems: DatasetItem[] = [];
    for (const imgFile of imgFiles) {
      try {
        const url = URL.createObjectURL(imgFile);
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error(`Could not decode ${imgFile.name}`));
          el.src = url;
        });
        URL.revokeObjectURL(url);

        const c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width;
        c.height = img.naturalHeight || img.height;
        c.getContext('2d')!.drawImage(img, 0, 0);

        const stem = fileStem(imgFile.name);
        const sidecarCaption = captionMap.get(stem) ?? '';
        addedItems.push(buildDatasetItemFromCanvas(c, imgFile.name, sidecarCaption));
      } catch {
        // skip invalid image cleanly
      }
    }

    setItems((prev) => {
      // Also attach any dropped .txt files to already-loaded matching images
      const updatedExisting = prev.map((it) => {
        const matched = captionMap.get(it.stem);
        return matched !== undefined ? { ...it, caption: matched } : it;
      });
      const combined = [...updatedExisting, ...addedItems];
      if (!selectedId && combined.length > 0) {
        setSelectedId(combined[0].id);
      } else if (addedItems.length > 0) {
        setSelectedId(addedItems[0].id);
      }
      return combined;
    });

    const parts: string[] = [];
    if (addedItems.length > 0) parts.push(`added ${addedItems.length} image${addedItems.length === 1 ? '' : 's'}`);
    if (captionMap.size > 0) parts.push(`paired ${captionMap.size} .txt caption${captionMap.size === 1 ? '' : 's'}`);
    if (parts.length > 0) {
      setStatusMsg(`Done — ${parts.join(' and ')}!`);
    }
  };

  // Compute bucket assignments + near-duplicate pairs live
  const assignments = useMemo(() => {
    const map = new Map<string, ReturnType<typeof assignBucket>>();
    for (const item of items) {
      map.set(item.id, assignBucket(item.width, item.height, bucketConfig, item.zoom));
    }
    return map;
  }, [items, bucketConfig]);

  const bucketCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      const label = assignments.get(item.id)?.bucket.label;
      if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [items, assignments]);

  const nearDuplicates = useMemo(() => findNearDuplicates(items, 8), [items]);
  const duplicateIds = useMemo(() => {
    const s = new Set<string>();
    for (const p of nearDuplicates) {
      s.add(p.aId);
      s.add(p.bId);
    }
    return s;
  }, [nearDuplicates]);

  const lowResCount = useMemo(
    () => items.filter((it) => assignments.get(it.id)?.isLowResWarning).length,
    [items, assignments]
  );

  const selectedItem = useMemo(
    () => items.find((it) => it.id === selectedId) ?? items[0] ?? null,
    [items, selectedId]
  );
  const selectedAssignment = selectedItem ? assignments.get(selectedItem.id) ?? null : null;

  const updateItem = useCallback((id: string, patch: Partial<DatasetItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const removeItem = (id: string) => {
    setItems((prev) => {
      const next = prev.filter((it) => it.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  // Interactive Focal-Point Crop Preview Renderer
  useEffect(() => {
    const canvas = cropCanvasRef.current;
    if (!canvas || !selectedItem || !selectedAssignment) return;

    const maxW = 640;
    const maxH = 380;
    const scale = Math.min(maxW / selectedItem.width, maxH / selectedItem.height);
    const drawW = Math.max(120, Math.round(selectedItem.width * scale));
    const drawH = Math.max(120, Math.round(selectedItem.height * scale));

    canvas.width = drawW;
    canvas.height = drawH;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, drawW, drawH);
    ctx.drawImage(selectedItem.canvas, 0, 0, drawW, drawH);

    const crop = computeFocalCropRect(
      selectedItem.width,
      selectedItem.height,
      selectedAssignment.bucket.width,
      selectedAssignment.bucket.height,
      selectedItem.focalX,
      selectedItem.focalY,
      selectedItem.zoom
    );

    const rx = crop.x * scale;
    const ry = crop.y * scale;
    const rw = crop.width * scale;
    const rh = crop.height * scale;

    // Darkened outside mask
    ctx.fillStyle = 'rgba(24, 15, 12, 0.56)';
    ctx.beginPath();
    ctx.rect(0, 0, drawW, drawH);
    ctx.rect(rx, ry, rw, rh);
    ctx.fill('evenodd');

    // Crisp crop border
    ctx.strokeStyle = '#FFD23F';
    ctx.lineWidth = 3;
    ctx.strokeRect(rx + 1.5, ry + 1.5, Math.max(1, rw - 3), Math.max(1, rh - 3));

    // Rule-of-thirds guides inside crop
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rx + rw / 3, ry);
    ctx.lineTo(rx + rw / 3, ry + rh);
    ctx.moveTo(rx + (rw * 2) / 3, ry);
    ctx.lineTo(rx + (rw * 2) / 3, ry + rh);
    ctx.moveTo(rx, ry + rh / 3);
    ctx.lineTo(rx + rw, ry + rh / 3);
    ctx.moveTo(rx, ry + (rh * 2) / 3);
    ctx.lineTo(rx + rw, ry + (rh * 2) / 3);
    ctx.stroke();

    // Focal-point pink bullseye handle
    const fx = selectedItem.focalX * drawW;
    const fy = selectedItem.focalY * drawH;
    ctx.fillStyle = '#FF5470';
    ctx.strokeStyle = '#3B1F16';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(fx, fy, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }, [selectedItem, selectedAssignment]);

  const updateFocalFromPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = cropCanvasRef.current;
    if (!canvas || !selectedItem) return;
    const rect = canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    updateItem(selectedItem.id, { focalX: nx, focalY: ny });
  };

  // Bulk caption operations
  const applyTriggerToAll = (position: 'prepend' | 'append') => {
    if (!triggerWord.trim() || items.length === 0) return;
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        caption: applyTriggerWord(it.caption, triggerWord, position),
      }))
    );
    setStatusMsg(
      `${position === 'prepend' ? 'Prepended' : 'Appended'} "${triggerWord.trim()}" to all ${items.length} captions.`
    );
  };

  const applyBulkFindReplace = () => {
    if (!findText || items.length === 0) return;
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        caption: bulkFindReplaceCaption(it.caption, findText, replaceText),
      }))
    );
    setStatusMsg(`Replaced "${findText}" across all ${items.length} captions.`);
  };

  const dedupeAllCaptions = () => {
    if (items.length === 0) return;
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        caption: formatTags(dedupeTags(parseTags(it.caption))),
      }))
    );
    setStatusMsg('Cleaned and deduplicated tags across every caption!');
  };

  const handleAddTagToSelected = () => {
    if (!selectedItem || !newTagInput.trim()) return;
    updateItem(selectedItem.id, {
      caption: addTagToCaption(selectedItem.caption, newTagInput),
    });
    setNewTagInput('');
  };

  // 1-Click ZIP Export yielding cleanly between items so browser stays responsive
  const exportDatasetZip = async () => {
    if (items.length === 0 || exporting) return;
    setExporting(true);
    setExportProgress({ done: 0, total: items.length });
    setStatusMsg('Building your dataset ZIP locally...');

    try {
      const zip = new JSZip();
      const mime =
        exportFormat === 'jpg'
          ? 'image/jpeg'
          : exportFormat === 'webp'
            ? 'image/webp'
            : 'image/png';
      const quality = exportFormat === 'png' ? undefined : 0.95;

      const jsonlEntries: Array<{ file_name: string; text: string }> = [];
      const summaryRows: Array<{
        file_name: string;
        source_name: string;
        source_size: string;
        bucket: string;
        upscale_factor: number;
      }> = [];

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const assign = assignments.get(item.id) ?? assignBucket(item.width, item.height, bucketConfig, item.zoom);
        const crop = computeFocalCropRect(
          item.width,
          item.height,
          assign.bucket.width,
          assign.bucket.height,
          item.focalX,
          item.focalY,
          item.zoom
        );

        const srcBmp = canvasToBitmap(item.canvas);
        const outBmp = renderCroppedBucketBitmap(
          srcBmp,
          crop,
          assign.bucket.width,
          assign.bucket.height
        );
        const outCanvas = bitmapToCanvas(outBmp);
        const blob = await canvasToBlob(outCanvas, mime, quality);
        // Free temporary canvas immediately to keep mobile memory flat
        outCanvas.width = 0;
        outCanvas.height = 0;

        const imgFilename = buildSequentialFilename(i, exportFormat, filenamePrefix, 4);
        const txtFilename = buildSequentialFilename(i, 'txt', filenamePrefix, 4);
        const cleanCaption = item.caption.trim();

        zip.file(imgFilename, blob);
        if (includeTxt) {
          zip.file(txtFilename, cleanCaption);
        }
        jsonlEntries.push({ file_name: imgFilename, text: cleanCaption });
        summaryRows.push({
          file_name: imgFilename,
          source_name: item.originalName,
          source_size: `${item.width}x${item.height}`,
          bucket: assign.bucket.label,
          upscale_factor: Number(assign.upscaleFactor.toFixed(2)),
        });

        setExportProgress({ done: i + 1, total: items.length });
        // Yield cleanly to browser UI loop between items
        await new Promise((r) => setTimeout(r, 0));
      }

      if (includeJsonl) {
        zip.file('metadata.jsonl', buildMetadataJsonl(jsonlEntries));
      }
      if (includeSummary) {
        zip.file(
          'bucket_summary.json',
          JSON.stringify(
            {
              preset: activePreset.label,
              base_resolution: bucketConfig.baseResolution,
              divisible_by: bucketConfig.divisibleBy,
              total_images: items.length,
              items: summaryRows,
            },
            null,
            2
          )
        );
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const zipName = filenamePrefix.trim()
        ? `${filenamePrefix.trim().replace(/[^a-zA-Z0-9_-]+/g, '_')}-dataset.zip`
        : 'pigture-lora-dataset.zip';
      downloadBlob(zipBlob, zipName);
      setStatusMsg(
        `Exported ${items.length} bucketed image${items.length === 1 ? '' : 's'} + captions (${formatBytes(zipBlob.size)})!`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Dataset ZIP export failed.');
    } finally {
      setExporting(false);
    }
  };

  const selectedTags = selectedItem ? parseTags(selectedItem.caption) : [];
  const selectedCropRect =
    selectedItem && selectedAssignment
      ? computeFocalCropRect(
          selectedItem.width,
          selectedItem.height,
          selectedAssignment.bucket.width,
          selectedAssignment.bucket.height,
          selectedItem.focalX,
          selectedItem.focalY,
          selectedItem.zoom
        )
      : null;

  return (
    <div className="space-y-5 min-w-0">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.txt"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleBatchFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Honest Scope + Batch Upload Bar */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleBatchFiles(e.dataTransfer.files);
        }}
        className="comic-card bg-[#FFF9F2] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="comic-btn comic-btn-primary text-xs"
            >
              <FolderPlus className="h-4 w-4" />
              Add Images + .txt Captions
            </button>
            <button
              type="button"
              onClick={loadSampleDataset}
              className="comic-btn comic-btn-yellow text-xs"
            >
              <Sparkles className="h-4 w-4" />
              Load 3-Image Sample
            </button>
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setItems([]);
                  setSelectedId(null);
                  setStatusMsg('Cleared dataset list.');
                }}
                className="comic-btn comic-btn-white text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear All
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
            <span className="rounded-full border-2 border-[#3B1F16] bg-white px-2.5 py-0.5 text-[#3B1F16]">
              {items.length} Image{items.length === 1 ? '' : 's'}
            </span>
            <span className="rounded-full border-2 border-[#3B1F16] bg-[#EDE9FE] px-2.5 py-0.5 text-[#4C1D95]">
              {bucketCounts.length} Bucket{bucketCounts.length === 1 ? '' : 's'}
            </span>
            {lowResCount === 0 && nearDuplicates.length === 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border-2 border-[#3B1F16] bg-[#DCFCE7] px-2.5 py-0.5 text-[#14532D]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                QA Clean
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border-2 border-[#3B1F16] bg-[#FEF3C7] px-2.5 py-0.5 text-[#92400E]">
                <AlertTriangle className="h-3.5 w-3.5" />
                {lowResCount + nearDuplicates.length} QA Notice{lowResCount + nearDuplicates.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>

        <p className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-[#5C3629]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#15803D]" />
          <span>
            100% local crop, Kohya/SDXL/Flux aspect bucketing, paired <code>.txt</code> caption editing &amp; ZIP packaging — drop photos and matching <code>.txt</code> sidecars together (no cloud uploads or fake AI captioning).
          </span>
        </p>

        {statusMsg && (
          <p
            data-dataset-status
            className="rounded-xl border-2 border-[#3B1F16] bg-[#DCFCE7] px-3 py-1.5 text-xs font-extrabold text-[#14532D]"
          >
            {statusMsg}
          </p>
        )}
      </div>

      {/* Bucket Configuration & Live Distribution */}
      <div className="comic-card bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {BUCKET_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPresetId(p.id)}
                className={`comic-btn px-2.5 py-1.5 text-xs ${
                  presetId === p.id ? 'comic-btn-pink' : 'comic-btn-white'
                }`}
              >
                <span>{p.label}</span>
                <span className="hidden text-[10px] opacity-75 sm:inline">({p.sublabel})</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold">
            <span className="text-[#6B4436]">Step:</span>
            <button
              type="button"
              onClick={() => setDivisibleBy(64)}
              className={`comic-btn px-2.5 py-1 text-xs ${
                divisibleBy === 64 ? 'comic-btn-sky' : 'comic-btn-white'
              }`}
            >
              ÷ 64
            </button>
            <button
              type="button"
              onClick={() => setDivisibleBy(32)}
              className={`comic-btn px-2.5 py-1 text-xs ${
                divisibleBy === 32 ? 'comic-btn-sky' : 'comic-btn-white'
              }`}
            >
              ÷ 32
            </button>
          </div>
        </div>

        {bucketCounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold">
            <span className="text-[#6B4436]">Active Buckets:</span>
            {bucketCounts.map(([label, count]) => (
              <span
                key={label}
                className="rounded-full border-2 border-[#3B1F16] bg-[#FFF0F6] px-2.5 py-0.5 text-[#3B1F16]"
              >
                {label} × {count}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Bulk Trigger Word & Find/Replace Bar */}
      <div className="comic-card-pink p-4">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <label className="mb-1 block text-xs font-extrabold text-[#3B1F16]">
              Trigger Word (Apply to All Captions)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={triggerWord}
                onChange={(e) => setTriggerWord(e.target.value)}
                placeholder="e.g. ohwx_pig"
                aria-label="Trigger word"
                className="comic-input min-w-0 flex-1 text-xs"
              />
              <button
                type="button"
                onClick={() => applyTriggerToAll('prepend')}
                className="comic-btn comic-btn-yellow px-2.5 py-1.5 text-xs"
              >
                Prepend All
              </button>
              <button
                type="button"
                onClick={() => applyTriggerToAll('append')}
                className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs"
              >
                Append All
              </button>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <label className="mb-1 block text-xs font-extrabold text-[#3B1F16]">
              Bulk Find &amp; Replace Across All Captions
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
                placeholder="Find text or tag..."
                aria-label="Bulk find text"
                className="comic-input min-w-0 flex-1 text-xs"
              />
              <input
                type="text"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder="Replace with..."
                aria-label="Bulk replace text"
                className="comic-input min-w-0 flex-1 text-xs"
              />
              <button
                type="button"
                onClick={applyBulkFindReplace}
                className="comic-btn comic-btn-sky px-2.5 py-1.5 text-xs"
              >
                <Replace className="h-3.5 w-3.5" />
                Replace All
              </button>
              <button
                type="button"
                onClick={dedupeAllCaptions}
                className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs"
              >
                Dedupe All
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Studio Workspace: Left Gallery + Right Focal Crop, Captions & Export */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Dataset Item Cards + QA Warnings */}
        <div className="min-w-0 space-y-3 lg:col-span-4">
          {(lowResCount > 0 || nearDuplicates.length > 0) && (
            <div
              data-qa-warnings
              className="rounded-2xl border-2 border-[#3B1F16] bg-[#FEF3C7] p-3 text-xs font-bold text-[#78350F] space-y-1.5"
            >
              <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#92400E]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Dataset QA Check
              </p>
              {lowResCount > 0 && (
                <p>
                  • <strong>{lowResCount}</strong> image{lowResCount === 1 ? '' : 's'} will upscale &gt;1.25× in this bucket. Try a smaller base preset (like 768px or 512px) or reduce zoom.
                </p>
              )}
              {nearDuplicates.length > 0 && (
                <p>
                  • <strong>{nearDuplicates.length}</strong> near-duplicate pair{nearDuplicates.length === 1 ? '' : 's'} spotted via 64-bit dHash (removing duplicates helps prevent LoRA overfitting).
                </p>
              )}
            </div>
          )}

          <div className="comic-card bg-white p-3 space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-extrabold text-[#3B1F16]">
                Dataset Queue ({items.length})
              </h2>
              <span className="text-[11px] font-bold text-[#6B4436]">Click to frame &amp; caption</span>
            </div>

            {items.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-[#3B1F16]/35 bg-[#FFF9F2] p-6 text-center text-xs font-bold text-[#6B4436]">
                Drop images + matching <code>.txt</code> files above, or click <strong>Load 3-Image Sample</strong>!
              </div>
            ) : (
              <div className="max-h-[540px] space-y-2 overflow-y-auto pr-0.5">
                {items.map((item, idx) => {
                  const assign = assignments.get(item.id);
                  const isSelected = selectedItem?.id === item.id;
                  const isDup = duplicateIds.has(item.id);
                  const exportName = buildSequentialFilename(idx, exportFormat, filenamePrefix, 4);
                  const tagCount = parseTags(item.caption).length;

                  return (
                    <div
                      key={item.id}
                      data-dataset-card
                      onClick={() => setSelectedId(item.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(item.id);
                        }
                      }}
                      className={`flex items-center gap-2.5 rounded-2xl border-2 border-[#3B1F16] p-2 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#FFE4F0] shadow-[3px_3px_0_#3B1F16]'
                          : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
                      }`}
                    >
                      <img
                        src={item.thumbUrl}
                        alt={item.originalName}
                        className="h-14 w-14 shrink-0 rounded-xl border-2 border-[#3B1F16] object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <p className="truncate font-display text-xs font-extrabold text-[#3B1F16]">
                            {exportName}
                          </p>
                          <button
                            type="button"
                            aria-label={`Remove ${item.originalName}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeItem(item.id);
                            }}
                            className="shrink-0 rounded-lg border border-[#3B1F16]/30 bg-white p-1 text-[#991B1B] hover:bg-[#FEE2E2]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                        <p className="truncate text-[11px] font-bold text-[#6B4436]">
                          {item.originalName} ({item.width}×{item.height})
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] font-extrabold">
                          {assign && (
                            <span className="rounded-full border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[#3B1F16]">
                              {assign.bucket.label}
                            </span>
                          )}
                          <span className="rounded-full border border-[#3B1F16] bg-[#E0F2FE] px-1.5 py-0.5 text-[#0C4A6E]">
                            {tagCount} tags
                          </span>
                          {assign?.isLowResWarning && (
                            <span className="rounded-full border border-[#3B1F16] bg-[#FEF3C7] px-1.5 py-0.5 text-[#92400E]">
                              Low-Res {assign.upscaleFactor.toFixed(2)}×
                            </span>
                          )}
                          {isDup && (
                            <span className="rounded-full border border-[#3B1F16] bg-[#FEE2E2] px-1.5 py-0.5 text-[#991B1B]">
                              Near-Dup
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Interactive Focal-Point Cropper + Tag-Chip Caption Editor + ZIP Export */}
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {selectedItem && selectedAssignment && selectedCropRect ? (
            <>
              {/* Interactive Focal-Point & Zoom Crop Card */}
              <div className="comic-card bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
                      Focal-Point Crop Preview
                    </h2>
                    <p className="text-xs font-bold text-[#6B4436]">
                      Drag anywhere on the photo to aim the crop frame — auto-clamped inside edges.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold">
                    <span className="rounded-full border-2 border-[#3B1F16] bg-[#FFD23F] px-2.5 py-0.5 text-[#3B1F16]">
                      Bucket: {selectedAssignment.bucket.label}
                    </span>
                    <span
                      className={`rounded-full border-2 border-[#3B1F16] px-2.5 py-0.5 ${
                        selectedAssignment.isLowResWarning
                          ? 'bg-[#FEF3C7] text-[#92400E]'
                          : 'bg-[#DCFCE7] text-[#14532D]'
                      }`}
                    >
                      Scale: {selectedAssignment.upscaleFactor.toFixed(2)}×
                    </span>
                  </div>
                </div>

                <div className="checkerboard-bg flex items-center justify-center overflow-hidden rounded-2xl border-[3px] border-[#3B1F16] p-2">
                  <canvas
                    ref={cropCanvasRef}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      dragCropRef.current = true;
                      updateFocalFromPointer(e);
                    }}
                    onPointerMove={(e) => {
                      if (!dragCropRef.current) return;
                      updateFocalFromPointer(e);
                    }}
                    onPointerUp={() => {
                      dragCropRef.current = false;
                    }}
                    onPointerCancel={() => {
                      dragCropRef.current = false;
                    }}
                    className="max-h-[380px] max-w-full cursor-crosshair touch-none rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3 sm:grid-cols-12 sm:items-center">
                  <div className="min-w-0 sm:col-span-7">
                    <div className="flex items-center justify-between text-xs font-extrabold text-[#3B1F16]">
                      <span>Crop Zoom</span>
                      <span>{selectedItem.zoom.toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.05}
                      value={selectedItem.zoom}
                      aria-label="Crop zoom"
                      onChange={(e) =>
                        updateItem(selectedItem.id, { zoom: Number(e.target.value) })
                      }
                      className="pig-slider mt-1"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-5 sm:justify-end">
                    <span className="text-[11px] font-bold text-[#6B4436]">
                      Crop: {Math.round(selectedCropRect.width)}×{Math.round(selectedCropRect.height)}px
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateItem(selectedItem.id, { focalX: 0.5, focalY: 0.5, zoom: 1 })
                      }
                      className="comic-btn comic-btn-white px-2.5 py-1 text-xs"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                      Center
                    </button>
                  </div>
                </div>
              </div>

              {/* Caption & Tag-Chip Editor */}
              <div className="comic-card bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 font-display text-lg font-extrabold text-[#3B1F16]">
                    <Tag className="h-4 w-4 text-[#FF5470]" />
                    Caption &amp; Tag Chips
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      const cap = selectedItem.caption;
                      setItems((prev) => prev.map((it) => ({ ...it, caption: cap })));
                      setStatusMsg('Copied this caption to all images in the dataset.');
                    }}
                    className="comic-btn comic-btn-white px-2.5 py-1 text-xs"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy Caption to All
                  </button>
                </div>

                {/* Interactive Tag Chips */}
                <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
                  {selectedTags.length === 0 ? (
                    <span className="text-xs font-bold text-[#7C4A3B]">
                      No tags yet — add tags below or type directly in the caption box.
                    </span>
                  ) : (
                    selectedTags.map((tag) => (
                      <span
                        key={tag}
                        data-tag-chip
                        className="inline-flex items-center gap-1 rounded-full border-2 border-[#3B1F16] bg-white px-2.5 py-0.5 text-xs font-extrabold text-[#3B1F16]"
                      >
                        <span>{tag}</span>
                        <button
                          type="button"
                          aria-label={`Remove tag ${tag}`}
                          onClick={() =>
                            updateItem(selectedItem.id, {
                              caption: removeTagFromCaption(selectedItem.caption, tag),
                            })
                          }
                          className="rounded-full p-0.5 text-[#FF5470] hover:bg-[#FFE4F0]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>

                {/* Add Tag Input */}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTagToSelected();
                      }
                    }}
                    placeholder="Add a comma tag (e.g. soft sunlight)..."
                    aria-label="Add new tag"
                    className="comic-input min-w-0 flex-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddTagToSelected}
                    className="comic-btn comic-btn-green px-3 py-1.5 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Tag
                  </button>
                </div>

                {/* Raw .txt Caption Editor */}
                <div>
                  <label className="mb-1 flex items-center gap-1 text-xs font-extrabold text-[#5C3629]">
                    <FileText className="h-3.5 w-3.5" />
                    Paired .txt Caption Content
                  </label>
                  <textarea
                    rows={3}
                    value={selectedItem.caption}
                    onChange={(e) =>
                      updateItem(selectedItem.id, { caption: e.target.value })
                    }
                    placeholder="Write comma-separated tags or natural-language caption..."
                    className="comic-input w-full min-w-0 text-xs leading-relaxed"
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="comic-card bg-white p-8 text-center">
              <p className="font-display text-lg font-extrabold text-[#3B1F16]">
                Add some images to start framing &amp; captioning!
              </p>
              <button
                type="button"
                onClick={loadSampleDataset}
                className="comic-btn comic-btn-yellow mt-3 text-xs"
              >
                <Sparkles className="h-4 w-4" />
                Load 3-Image Sample Dataset
              </button>
            </div>
          )}

          {/* 1-Click Dataset ZIP Export Panel */}
          <div className="comic-card-yellow p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
                Package &amp; Download Dataset ZIP
              </h2>
              <span className="text-xs font-extrabold text-[#6B4436]">
                Lanczos-3 Resampling • Sequential Naming
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <p className="mb-1 text-xs font-extrabold text-[#3B1F16]">Image Format</p>
                <div className="flex flex-wrap gap-1.5">
                  {(['png', 'jpg', 'webp'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setExportFormat(fmt)}
                      className={`comic-btn flex-1 px-2.5 py-1 text-xs uppercase ${
                        exportFormat === fmt ? 'comic-btn-primary' : 'comic-btn-white'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="min-w-0">
                <label className="mb-1 block text-xs font-extrabold text-[#3B1F16]">
                  Optional Filename Prefix (blank = 0001.{exportFormat})
                </label>
                <input
                  type="text"
                  value={filenamePrefix}
                  onChange={(e) => setFilenamePrefix(e.target.value)}
                  placeholder="e.g. piggy (optional)"
                  className="comic-input w-full min-w-0 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-bold text-[#3B1F16]">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeTxt}
                  onChange={(e) => setIncludeTxt(e.target.checked)}
                />
                Paired <code>.txt</code> files (Kohya / OneTrainer)
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeJsonl}
                  onChange={(e) => setIncludeJsonl(e.target.checked)}
                />
                HuggingFace <code>metadata.jsonl</code>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeSummary}
                  onChange={(e) => setIncludeSummary(e.target.checked)}
                />
                <code>bucket_summary.json</code>
              </label>
            </div>

            {exporting && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-extrabold text-[#3B1F16]">
                  <span>Processing images with Lanczos-3...</span>
                  <span>
                    {exportProgress.done} / {exportProgress.total}
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full border-2 border-[#3B1F16] bg-white">
                  <div
                    className="h-full bg-[#57CC99] transition-all duration-150"
                    style={{
                      width: `${Math.round((exportProgress.done / Math.max(1, exportProgress.total)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={items.length === 0 || exporting}
              onClick={exportDatasetZip}
              className="comic-btn comic-btn-primary w-full py-2.5 text-sm"
            >
              <Archive className="h-4 w-4" />
              {exporting
                ? `Packaging ${exportProgress.done} / ${exportProgress.total}...`
                : `Download Dataset ZIP (${items.length} Image${items.length === 1 ? '' : 's'})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
