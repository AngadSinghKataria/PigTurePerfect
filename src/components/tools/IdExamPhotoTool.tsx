import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  FileText,
  PenTool,
  Printer,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  ZoomIn,
  AlertTriangle,
} from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { bytesToBlob, canvasToBlob, downloadBlob } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import {
  ID_EXAM_PRESETS,
  getPresetById,
  physicalSpecToPixels,
  encodeJpegInKbRange,
  readJpegDpi,
  cleanSignatureBitmap,
  computePrintSheetLayout,
  buildPrintSheetPdf,
  type DimensionUnit,
  type PresetGroup,
  type PrintSheetKey,
  type RangeEncodeResult,
  type SignatureInkTone,
} from '@/lib/engines/idExamPhoto';

/** Generates a built-in realistic illustrated portrait sample on a soft studio backdrop. */
function createSamplePortraitCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 760;
  c.height = 920;
  const ctx = c.getContext('2d')!;

  // Clean soft light studio backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, c.height);
  bg.addColorStop(0, '#F9FAFB');
  bg.addColorStop(1, '#F3F4F6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle studio vignette
  const rad = ctx.createRadialGradient(380, 390, 90, 380, 420, 520);
  rad.addColorStop(0, 'rgba(255,255,255,0.65)');
  rad.addColorStop(1, 'rgba(229,231,235,0.28)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, c.width, c.height);

  // Shoulders & blazer collar
  ctx.fillStyle = '#1E3A5F';
  ctx.beginPath();
  ctx.moveTo(110, 920);
  ctx.quadraticCurveTo(145, 700, 290, 650);
  ctx.lineTo(470, 650);
  ctx.quadraticCurveTo(615, 700, 650, 920);
  ctx.closePath();
  ctx.fill();

  // White shirt V-neck
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(310, 648);
  ctx.lineTo(380, 790);
  ctx.lineTo(450, 648);
  ctx.closePath();
  ctx.fill();

  // Neck
  ctx.fillStyle = '#D99B72';
  ctx.beginPath();
  ctx.roundRect(332, 540, 96, 130, 34);
  ctx.fill();

  // Neck shadow
  ctx.fillStyle = 'rgba(130, 68, 35, 0.22)';
  ctx.beginPath();
  ctx.ellipse(380, 580, 48, 22, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair back volume
  ctx.fillStyle = '#2A1B14';
  ctx.beginPath();
  ctx.ellipse(380, 350, 166, 205, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ears
  ctx.fillStyle = '#E0A47A';
  ctx.beginPath();
  ctx.ellipse(238, 410, 24, 42, -0.1, 0, Math.PI * 2);
  ctx.ellipse(522, 410, 24, 42, 0.1, 0, Math.PI * 2);
  ctx.fill();

  // Face oval
  const skin = ctx.createRadialGradient(360, 360, 30, 380, 405, 195);
  skin.addColorStop(0, '#F0BC96');
  skin.addColorStop(1, '#DC9D74');
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.ellipse(380, 400, 138, 178, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair top & side parting
  ctx.fillStyle = '#23150F';
  ctx.beginPath();
  ctx.moveTo(234, 380);
  ctx.quadraticCurveTo(235, 205, 385, 195);
  ctx.quadraticCurveTo(525, 200, 526, 380);
  ctx.quadraticCurveTo(500, 285, 435, 275);
  ctx.quadraticCurveTo(360, 255, 295, 290);
  ctx.quadraticCurveTo(255, 315, 234, 380);
  ctx.closePath();
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = '#2A1B14';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(290, 355);
  ctx.quadraticCurveTo(324, 342, 354, 355);
  ctx.moveTo(406, 355);
  ctx.quadraticCurveTo(436, 342, 470, 355);
  ctx.stroke();

  // Eyes (around y = 392, ~42% from top)
  for (const ex of [324, 436]) {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(ex, 392, 24, 13, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#3B2316';
    ctx.beginPath();
    ctx.arc(ex, 392, 10.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#111111';
    ctx.beginPath();
    ctx.arc(ex, 392, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex + 3.5, 388.5, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nose
  ctx.strokeStyle = '#B87A55';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(380, 392);
  ctx.lineTo(372, 456);
  ctx.quadraticCurveTo(380, 466, 392, 458);
  ctx.stroke();

  // Gentle neutral passport expression
  ctx.strokeStyle = '#A85549';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(340, 502);
  ctx.quadraticCurveTo(380, 516, 420, 502);
  ctx.stroke();

  return c;
}

/** Generates a realistic handwritten signature on slightly gray-shadowed paper for signature cleanup demo. */
function createSampleSignatureCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 720;
  c.height = 300;
  const ctx = c.getContext('2d')!;

  // Slightly uneven warm-gray phone-photo paper backdrop
  const paper = ctx.createLinearGradient(0, 0, c.width, c.height);
  paper.addColorStop(0, '#E3DFD7');
  paper.addColorStop(0.55, '#ECE9E2');
  paper.addColorStop(1, '#D6D1C7');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, c.width, c.height);

  // Faint ruled line
  ctx.strokeStyle = 'rgba(130, 145, 170, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(40, 215);
  ctx.lineTo(680, 215);
  ctx.stroke();

  // Realistic cursive pen strokes in dark navy-blue ink
  ctx.strokeStyle = '#1E2D5A';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(108, 198);
  ctx.bezierCurveTo(135, 85, 185, 65, 195, 125);
  ctx.bezierCurveTo(202, 165, 150, 178, 128, 156);
  ctx.bezierCurveTo(165, 142, 225, 138, 250, 175);
  ctx.bezierCurveTo(265, 198, 285, 122, 305, 150);
  ctx.bezierCurveTo(320, 172, 338, 188, 362, 142);
  ctx.bezierCurveTo(382, 102, 398, 188, 424, 168);
  ctx.bezierCurveTo(448, 150, 474, 106, 488, 148);
  ctx.bezierCurveTo(500, 184, 535, 176, 578, 146);
  ctx.stroke();

  // Signature underline flourish
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(148, 214);
  ctx.quadraticCurveTo(350, 192, 608, 206);
  ctx.stroke();

  return c;
}

const GROUP_LABELS: Array<{ id: PresetGroup; label: string }> = [
  { id: 'india-exams', label: 'India Exams' },
  { id: 'india-id', label: 'India IDs' },
  { id: 'global-passport', label: 'Global Passports' },
  { id: 'custom', label: 'Custom' },
];

export const IdExamPhotoTool: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement>(null);
  const sheetPreviewRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('passport-photo.jpg');
  const [activeGroup, setActiveGroup] = useState<PresetGroup>('india-exams');
  const [presetId, setPresetId] = useState<string>('ssc-photo');

  // Active dimensions & range (initialized from preset, editable anytime)
  const [specWidth, setSpecWidth] = useState(35);
  const [specHeight, setSpecHeight] = useState(45);
  const [specUnit, setSpecUnit] = useState<DimensionUnit>('mm');
  const [specDpi, setSpecDpi] = useState(200);
  const [minKB, setMinKB] = useState(20);
  const [maxKB, setMaxKB] = useState(50);
  const [bgHex, setBgHex] = useState('#FFFFFF');

  // Interactive pan / zoom / fine-rotate framing
  const [zoom, setZoom] = useState(1.0);
  const [panX, setPanX] = useState(0); // normalized -1..1
  const [panY, setPanY] = useState(0); // normalized -1..1
  const [rotateDeg, setRotateDeg] = useState(0);
  const [showGuides, setShowGuides] = useState(true);

  // Signature cleanup options
  const [signatureMode, setSignatureMode] = useState(false);
  const [whiteLift, setWhiteLift] = useState(68);
  const [inkDarkness, setInkDarkness] = useState(78);
  const [inkTone, setInkTone] = useState<SignatureInkTone>('black');

  // Optional Name + Date of Photo (DOP) strip
  const [showNameDate, setShowNameDate] = useState(false);
  const [candidateName, setCandidateName] = useState('ANANYA SHARMA');
  const [photoDate, setPhotoDate] = useState('27-12-2026');

  // Live verification badge state
  const [verifiedExport, setVerifiedExport] = useState<RangeEncodeResult | null>(null);
  const [verifiedDpi, setVerifiedDpi] = useState<number | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  // Printable multi-copy sheet options
  const [sheetKey, setSheetKey] = useState<PrintSheetKey>('4x6');
  const [maxCopies, setMaxCopies] = useState<number>(0); // 0 = Auto Max Fit

  const activePreset = useMemo(() => getPresetById(presetId), [presetId]);

  const applyPreset = useCallback((id: string) => {
    const p = getPresetById(id);
    setPresetId(p.id);
    setActiveGroup(p.group);
    setSpecWidth(p.width);
    setSpecHeight(p.height);
    setSpecUnit(p.unit);
    setSpecDpi(p.dpi);
    setMinKB(p.minKB);
    setMaxKB(p.maxKB);
    setBgHex(p.backgroundHex);
    setSignatureMode(p.kind === 'signature');
    if (p.kind === 'signature') {
      setShowNameDate(false);
    }
    setPanX(0);
    setPanY(0);
    setZoom(1.0);
    setRotateDeg(0);
  }, []);

  const loadSource = useCallback((c: HTMLCanvasElement, name: string) => {
    setSrcCanvas(c);
    setFileName(name);
    setPanX(0);
    setPanY(0);
    setZoom(1.0);
    setRotateDeg(0);
  }, []);

  usePendingImage((c, name) => loadSource(c, name));

  const handleFileChange = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const f = files[0];
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not open image file'));
        el.src = url;
      });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d')!.drawImage(img, 0, 0);
      loadSource(c, f.name);
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const pixelDims = useMemo(
    () => physicalSpecToPixels(specWidth, specHeight, specUnit, specDpi),
    [specWidth, specHeight, specUnit, specDpi]
  );

  // Pre-clean signature canvas when signatureMode is enabled
  const processedSource = useMemo(() => {
    if (!srcCanvas) return null;
    if (!signatureMode) return srcCanvas;
    const bmp = canvasToBitmap(srcCanvas);
    const cleaned = cleanSignatureBitmap(bmp, { whiteLift, inkDarkness, inkTone });
    return bitmapToCanvas(cleaned);
  }, [srcCanvas, signatureMode, whiteLift, inkDarkness, inkTone]);

  /** Renders the exact clean output canvas at full target pixel dimensions (no guide overlays). */
  const renderOutputCanvas = useCallback((): HTMLCanvasElement | null => {
    if (!processedSource) return null;
    const { widthPx, heightPx } = pixelDims;
    const out = document.createElement('canvas');
    out.width = widthPx;
    out.height = heightPx;
    const ctx = out.getContext('2d')!;

    ctx.fillStyle = signatureMode ? '#FFFFFF' : bgHex;
    ctx.fillRect(0, 0, widthPx, heightPx);

    // Reserve bottom strip height if Name + DOP bar is enabled
    const stripHeight = showNameDate && !signatureMode ? Math.max(28, Math.round(heightPx * 0.145)) : 0;
    const photoAreaH = Math.max(16, heightPx - stripHeight);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, widthPx, photoAreaH);
    ctx.clip();

    // Base cover/contain scale: cover for portraits, contain for signatures so full autograph stays visible
    const baseScale = signatureMode
      ? Math.min(widthPx / processedSource.width, photoAreaH / processedSource.height) * 0.92
      : Math.max(widthPx / processedSource.width, photoAreaH / processedSource.height);

    const effScale = baseScale * zoom;
    const drawW = processedSource.width * effScale;
    const drawH = processedSource.height * effScale;

    ctx.translate(widthPx / 2 + panX * widthPx * 0.5, photoAreaH / 2 + panY * photoAreaH * 0.5);
    ctx.rotate((rotateDeg * Math.PI) / 180);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(processedSource, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Crisp bottom Name + Date of Photo (DOP) strip
    if (stripHeight > 0) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, photoAreaH, widthPx, stripHeight);
      ctx.strokeStyle = '#333333';
      ctx.lineWidth = Math.max(1, Math.round(heightPx * 0.004));
      ctx.beginPath();
      ctx.moveTo(0, photoAreaH);
      ctx.lineTo(widthPx, photoAreaH);
      ctx.stroke();

      ctx.fillStyle = '#111111';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const cleanName = candidateName.trim().toUpperCase();
      const cleanDate = photoDate.trim();
      const fontBase = Math.max(9, Math.round(stripHeight * 0.36));

      if (cleanName && cleanDate) {
        ctx.font = `700 ${fontBase}px Arial, Helvetica, sans-serif`;
        ctx.fillText(cleanName, widthPx / 2, photoAreaH + stripHeight * 0.34, widthPx - 12);
        ctx.font = `600 ${Math.max(8, Math.round(fontBase * 0.88))}px Arial, Helvetica, sans-serif`;
        ctx.fillText(`DOP: ${cleanDate}`, widthPx / 2, photoAreaH + stripHeight * 0.72, widthPx - 12);
      } else if (cleanName || cleanDate) {
        ctx.font = `700 ${Math.round(fontBase * 1.08)}px Arial, Helvetica, sans-serif`;
        ctx.fillText(cleanName || `DOP: ${cleanDate}`, widthPx / 2, photoAreaH + stripHeight * 0.52, widthPx - 12);
      }
    }

    return out;
  }, [
    processedSource,
    pixelDims,
    signatureMode,
    bgHex,
    showNameDate,
    zoom,
    panX,
    panY,
    rotateDeg,
    candidateName,
    photoDate,
  ]);

  // Draw interactive framing preview with biometric guide overlays
  useEffect(() => {
    const view = stageCanvasRef.current;
    const out = renderOutputCanvas();
    if (!view || !out) return;

    const maxW = 460;
    const maxH = 440;
    const scale = Math.min(maxW / out.width, maxH / out.height);
    const dispW = Math.max(180, Math.round(out.width * scale));
    const dispH = Math.max(100, Math.round(out.height * scale));
    view.width = dispW;
    view.height = dispH;

    const ctx = view.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(out, 0, 0, dispW, dispH);

    // Biometric Crown / Eye-Line / Chin guide overlay (preview only, never baked into download)
    if (showGuides && !signatureMode) {
      const guides = activePreset.guides ?? {
        headTopMin: 0.08,
        headTopMax: 0.14,
        chinMin: 0.72,
        chinMax: 0.82,
        eyeLineMin: 0.36,
        eyeLineMax: 0.45,
      };
      const stripFrac = showNameDate ? 0.145 : 0;
      const effH = dispH * (1 - stripFrac);

      // Center vertical axis
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(dispW / 2, 0);
      ctx.lineTo(dispW / 2, effH);
      ctx.stroke();

      // Head oval guide
      const ovalTop = effH * ((guides.headTopMin + guides.headTopMax) / 2);
      const ovalBot = effH * ((guides.chinMin + guides.chinMax) / 2);
      const ovalCy = (ovalTop + ovalBot) / 2;
      const ovalRy = (ovalBot - ovalTop) / 2;
      const ovalRx = Math.min(dispW * 0.36, ovalRy * 0.76);

      ctx.strokeStyle = 'rgba(255, 84, 112, 0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.ellipse(dispW / 2, ovalCy, ovalRx, ovalRy, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Eye-line band
      const eyeTop = effH * guides.eyeLineMin;
      const eyeBot = effH * guides.eyeLineMax;
      ctx.fillStyle = 'rgba(87, 204, 153, 0.18)';
      ctx.fillRect(0, eyeTop, dispW, eyeBot - eyeTop);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#15803D';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, (eyeTop + eyeBot) / 2);
      ctx.lineTo(dispW, (eyeTop + eyeBot) / 2);
      ctx.stroke();

      // Top of head & Chin horizontal ticks
      ctx.setLineDash([]);
      ctx.strokeStyle = '#FF5470';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(dispW * 0.15, ovalTop);
      ctx.lineTo(dispW * 0.85, ovalTop);
      ctx.moveTo(dispW * 0.18, ovalBot);
      ctx.lineTo(dispW * 0.82, ovalBot);
      ctx.stroke();

      // Small readable badges
      const drawPill = (text: string, y: number, bg: string, fg: string) => {
        ctx.font = '700 10px system-ui, sans-serif';
        const tw = ctx.measureText(text).width + 10;
        const px = 6;
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.roundRect(px, Math.max(4, y - 8), tw, 16, 6);
        ctx.fill();
        ctx.fillStyle = fg;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, px + 5, Math.max(12, y));
      };

      drawPill('Head Top', ovalTop, 'rgba(255, 84, 112, 0.92)', '#FFFFFF');
      drawPill('Eye Line', (eyeTop + eyeBot) / 2, 'rgba(21, 128, 61, 0.9)', '#FFFFFF');
      drawPill('Chin', ovalBot, 'rgba(59, 31, 22, 0.88)', '#FFFFFF');
      ctx.restore();
    }
  }, [renderOutputCanvas, showGuides, signatureMode, activePreset, showNameDate]);

  // Live debounced KB + JFIF DPI verification pass
  useEffect(() => {
    if (!processedSource) {
      setVerifiedExport(null);
      setVerifiedDpi(null);
      return;
    }

    let cancelled = false;
    setIsVerifying(true);
    const timer = setTimeout(async () => {
      const out = renderOutputCanvas();
      if (!out || cancelled) return;
      try {
        const res = await encodeJpegInKbRange({
          minKB,
          maxKB,
          dpi: specDpi,
          encodeAtQuality: async (q) => {
            const blob = await canvasToBlob(out, 'image/jpeg', q);
            return new Uint8Array(await blob.arrayBuffer());
          },
        });
        if (cancelled) return;
        const headerDpi = readJpegDpi(res.bytes);
        setVerifiedExport(res);
        setVerifiedDpi(headerDpi?.xDpi ?? specDpi);
      } finally {
        if (!cancelled) setIsVerifying(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [processedSource, renderOutputCanvas, minKB, maxKB, specDpi]);

  // Printable multi-copy sheet layout
  const sheetLayout = useMemo(
    () =>
      computePrintSheetLayout({
        photoWidthMm: pixelDims.widthMm,
        photoHeightMm: pixelDims.heightMm,
        sheet: sheetKey,
        dpi: 300,
        maxCopies,
      }),
    [pixelDims.widthMm, pixelDims.heightMm, sheetKey, maxCopies]
  );

  // Render live miniature sheet preview
  useEffect(() => {
    const preview = sheetPreviewRef.current;
    const photo = renderOutputCanvas();
    if (!preview || !photo) return;

    const maxPreviewW = 320;
    const scale = maxPreviewW / sheetLayout.sheetWidthPx;
    preview.width = Math.round(sheetLayout.sheetWidthPx * scale);
    preview.height = Math.round(sheetLayout.sheetHeightPx * scale);

    const ctx = preview.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, preview.width, preview.height);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    for (const p of sheetLayout.placements) {
      const x = p.xPx * scale;
      const y = p.yPx * scale;
      const w = p.widthPx * scale;
      const h = p.heightPx * scale;
      ctx.drawImage(photo, x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }
  }, [sheetLayout, renderOutputCanvas]);

  // Pointer drag pan handlers
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: panX,
      origY: panY,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = ((e.clientX - dragRef.current.startX) / Math.max(1, rect.width)) * 2;
    const dy = ((e.clientY - dragRef.current.startY) / Math.max(1, rect.height)) * 2;
    setPanX(Math.max(-1.2, Math.min(1.2, dragRef.current.origX + dx)));
    setPanY(Math.max(-1.2, Math.min(1.2, dragRef.current.origY + dy)));
  };

  const onPointerUp = () => {
    dragRef.current.active = false;
  };

  const cleanBaseName = fileName.replace(/\.[^.]+$/, '') || 'id-photo';

  const handleDownloadJpg = async () => {
    if (verifiedExport) {
      const blob = bytesToBlob(verifiedExport.bytes, 'image/jpeg');
      downloadBlob(blob, `${cleanBaseName}-${presetId}-${specDpi}dpi.jpg`);
      return;
    }
    const out = renderOutputCanvas();
    if (!out) return;
    const res = await encodeJpegInKbRange({
      minKB,
      maxKB,
      dpi: specDpi,
      encodeAtQuality: async (q) => {
        const blob = await canvasToBlob(out, 'image/jpeg', q);
        return new Uint8Array(await blob.arrayBuffer());
      },
    });
    downloadBlob(bytesToBlob(res.bytes, 'image/jpeg'), `${cleanBaseName}-${presetId}-${specDpi}dpi.jpg`);
  };

  const handleDownloadPng = async () => {
    const out = renderOutputCanvas();
    if (!out) return;
    const blob = await canvasToBlob(out, 'image/png');
    downloadBlob(blob, `${cleanBaseName}-${presetId}.png`);
  };

  const handleDownloadSheetPng = async () => {
    const photo = renderOutputCanvas();
    if (!photo) return;
    const sheetCanvas = document.createElement('canvas');
    sheetCanvas.width = sheetLayout.sheetWidthPx;
    sheetCanvas.height = sheetLayout.sheetHeightPx;
    const ctx = sheetCanvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

    ctx.strokeStyle = '#D1D5DB';
    ctx.lineWidth = 2;
    for (const p of sheetLayout.placements) {
      ctx.drawImage(photo, p.xPx, p.yPx, p.widthPx, p.heightPx);
      ctx.strokeRect(p.xPx, p.yPx, p.widthPx, p.heightPx);
    }
    const blob = await canvasToBlob(sheetCanvas, 'image/png');
    downloadBlob(blob, `${cleanBaseName}-${sheetKey}-${sheetLayout.totalCopies}copies-300dpi.png`);
  };

  const handleDownloadSheetPdf = () => {
    const photo = renderOutputCanvas();
    if (!photo) return;
    const dataUrl = photo.toDataURL('image/jpeg', 0.96);
    const pdfBytes = buildPrintSheetPdf(dataUrl, sheetLayout, 'JPEG');
    downloadBlob(
      bytesToBlob(pdfBytes, 'application/pdf'),
      `${cleanBaseName}-${sheetKey}-${sheetLayout.totalCopies}copies-print.pdf`
    );
  };

  const groupPresets = useMemo(
    () => ID_EXAM_PRESETS.filter((p) => p.group === activeGroup),
    [activeGroup]
  );

  // Dropzone landing view
  if (!srcCanvas) {
    return (
      <div className="comic-card flex flex-col items-center justify-center bg-[#FFF9F2] p-6 text-center md:p-10">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            handleFileChange(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border-[3px] border-[#3B1F16] bg-[#FFB8D9] shadow-[3px_3px_0_#3B1F16]">
          <Camera className="h-7 w-7 text-[#3B1F16]" />
        </div>
        <h2 className="font-display text-xl font-extrabold text-[#3B1F16] sm:text-2xl">
          Drop your photo or signature right here!
        </h2>
        <p className="mt-1.5 max-w-lg text-sm font-semibold text-[#6B4436]">
          Make exact passport, visa, or exam form photos (UPSC, SSC, NEET, JEE, GATE, IBPS, US 2×2, UK/EU) with verified DPI &amp; KB limits — 100% private on your device.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="comic-btn comic-btn-primary text-sm"
          >
            <Upload className="h-4 w-4" />
            Pick Photo or Signature
          </button>
          <button
            type="button"
            onClick={() => {
              applyPreset('ssc-photo');
              loadSource(createSamplePortraitCanvas(), 'sample-portrait.png');
            }}
            className="comic-btn comic-btn-yellow text-sm"
          >
            <Sparkles className="h-4 w-4" />
            Try Sample Portrait
          </button>
          <button
            type="button"
            onClick={() => {
              applyPreset('ssc-signature');
              loadSource(createSampleSignatureCanvas(), 'sample-signature.png');
            }}
            className="comic-btn comic-btn-sky text-sm"
          >
            <PenTool className="h-4 w-4" />
            Try Sample Signature
          </button>
        </div>

        <div className="mt-5 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full border-2 border-[#3B1F16] bg-[#DCFCE7] px-3 py-1 text-xs font-bold text-[#14532D]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          100% Private on Your Device • Personal IDs &amp; Signatures Never Leave Your Browser
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Controls Panel */}
      <div className="comic-card min-w-0 space-y-5 bg-white p-4 sm:p-5 lg:col-span-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold text-[#3B1F16]">
            1. Pick Exam or Passport Size
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                applyPreset('ssc-signature');
                loadSource(createSampleSignatureCanvas(), 'sample-signature.png');
              }}
              className="comic-btn comic-btn-sky px-2.5 py-1 text-xs"
            >
              Sample Sign
            </button>
            <button
              type="button"
              onClick={() => setSrcCanvas(null)}
              className="comic-btn comic-btn-white px-2.5 py-1 text-xs"
            >
              New Pic
            </button>
          </div>
        </div>

        {/* Preset Category Tabs */}
        <div className="flex flex-wrap gap-1.5">
          {GROUP_LABELS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                setActiveGroup(g.id);
                const first = ID_EXAM_PRESETS.find((p) => p.group === g.id);
                if (first) applyPreset(first.id);
              }}
              className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-xs font-extrabold transition-colors ${
                activeGroup === g.id ? 'bg-[#FFD23F] shadow-[2px_2px_0_#3B1F16]' : 'bg-[#FFF9F2]'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        {/* Preset Grid */}
        <div className="grid grid-cols-2 gap-1.5">
          {groupPresets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`min-w-0 rounded-xl border-2 border-[#3B1F16] px-2.5 py-2 text-left text-xs font-extrabold transition-colors ${
                presetId === p.id
                  ? 'bg-[#FFB8D9] shadow-[2px_2px_0_#3B1F16]'
                  : 'bg-white hover:bg-[#FFF0F6]'
              }`}
            >
              <div className="truncate text-[#3B1F16]">{p.shortLabel}</div>
              <div className="truncate text-[10px] font-bold text-[#6B4436]">
                {p.width}×{p.height} {p.unit} • {p.minKB}–{p.maxKB} KB
              </div>
            </button>
          ))}
        </div>

        <div className="rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3 text-xs font-bold text-[#5C3629]">
          <span className="font-display text-sm font-extrabold text-[#3B1F16]">{activePreset.name}:</span>{' '}
          {activePreset.notes}
        </div>

        {/* Editable Dimensions, DPI & KB Range */}
        <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6]/50 p-3">
          <p className="font-display text-xs font-extrabold uppercase tracking-wide text-[#FF5470]">
            Size, DPI Header &amp; File Size Rules
          </p>
          <div className="grid grid-cols-3 gap-2">
            <label className="min-w-0 text-[11px] font-extrabold">
              Width
              <input
                type="number"
                min={1}
                step="any"
                value={specWidth}
                onChange={(e) => setSpecWidth(Math.max(1, Number(e.target.value) || 1))}
                className="comic-input mt-1 w-full min-w-0 px-2 py-1 text-xs"
              />
            </label>
            <label className="min-w-0 text-[11px] font-extrabold">
              Height
              <input
                type="number"
                min={1}
                step="any"
                value={specHeight}
                onChange={(e) => setSpecHeight(Math.max(1, Number(e.target.value) || 1))}
                className="comic-input mt-1 w-full min-w-0 px-2 py-1 text-xs"
              />
            </label>
            <label className="min-w-0 text-[11px] font-extrabold">
              Unit
              <select
                value={specUnit}
                onChange={(e) => setSpecUnit(e.target.value as DimensionUnit)}
                className="comic-input mt-1 w-full min-w-0 px-2 py-1 text-xs"
              >
                <option value="mm">mm</option>
                <option value="in">in</option>
                <option value="px">px</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="min-w-0 text-[11px] font-extrabold">
              DPI Header
              <input
                type="number"
                min={72}
                max={600}
                value={specDpi}
                onChange={(e) => setSpecDpi(Math.max(72, Math.min(600, Number(e.target.value) || 200)))}
                className="comic-input mt-1 w-full min-w-0 px-2 py-1 text-xs"
              />
            </label>
            <label className="min-w-0 text-[11px] font-extrabold">
              Min KB
              <input
                type="number"
                min={0}
                max={5000}
                value={minKB}
                onChange={(e) => setMinKB(Math.max(0, Number(e.target.value) || 0))}
                className="comic-input mt-1 w-full min-w-0 px-2 py-1 text-xs"
              />
            </label>
            <label className="min-w-0 text-[11px] font-extrabold">
              Max KB
              <input
                type="number"
                min={1}
                max={10000}
                value={maxKB}
                onChange={(e) => setMaxKB(Math.max(1, Number(e.target.value) || 50))}
                className="comic-input mt-1 w-full min-w-0 px-2 py-1 text-xs"
              />
            </label>
          </div>
        </div>

        {/* Pan, Zoom & Fine Rotate */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-display text-xs font-extrabold uppercase tracking-wide text-[#FF5470]">
              2. Frame, Zoom &amp; Straighten
            </span>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPanX(0);
                setPanY(0);
                setRotateDeg(0);
              }}
              className="comic-btn comic-btn-white px-2 py-0.5 text-[11px]"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Frame
            </button>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs font-extrabold">
              <span className="inline-flex items-center gap-1">
                <ZoomIn className="h-3.5 w-3.5 text-[#FF5470]" />
                Zoom
              </span>
              <span>{Math.round(zoom * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.6}
              step={0.02}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="pig-slider"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs font-extrabold">
              <span>Fine Tilt / Straighten</span>
              <span>{rotateDeg > 0 ? `+${rotateDeg}°` : `${rotateDeg}°`}</span>
            </div>
            <input
              type="range"
              min={-15}
              max={15}
              step={0.5}
              value={rotateDeg}
              onChange={(e) => setRotateDeg(Number(e.target.value))}
              className="pig-slider"
            />
          </div>

          {!signatureMode && (
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold">
              <input
                type="checkbox"
                checked={showGuides}
                onChange={(e) => setShowGuides(e.target.checked)}
                className="h-4 w-4 accent-[#FF5470]"
              />
              Show Head Crown, Eye-Line &amp; Chin Guides (preview only)
            </label>
          )}
        </div>

        {/* Signature Cleanup Mode */}
        <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#EFF6FF] p-3">
          <label className="flex cursor-pointer items-center gap-2 font-display text-xs font-extrabold text-[#3B1F16]">
            <input
              type="checkbox"
              checked={signatureMode}
              onChange={(e) => setSignatureMode(e.target.checked)}
              className="h-4 w-4 accent-[#38BDF8]"
            />
            Signature Cleanup Mode (Pure White Paper + Crisp Ink)
          </label>

          {signatureMode && (
            <div className="space-y-2.5 pt-1">
              <div>
                <div className="mb-0.5 flex justify-between text-[11px] font-extrabold">
                  <span>Paper White Lift</span>
                  <span>{whiteLift}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={95}
                  value={whiteLift}
                  onChange={(e) => setWhiteLift(Number(e.target.value))}
                  className="pig-slider"
                />
              </div>
              <div>
                <div className="mb-0.5 flex justify-between text-[11px] font-extrabold">
                  <span>Ink Boldness</span>
                  <span>{inkDarkness}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={inkDarkness}
                  onChange={(e) => setInkDarkness(Number(e.target.value))}
                  className="pig-slider"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['black', 'Crisp Black Ink'],
                    ['blue-black', 'Deep Blue Ink'],
                    ['original', 'Original Color'],
                  ] as const
                ).map(([tone, lbl]) => (
                  <button
                    key={tone}
                    type="button"
                    onClick={() => setInkTone(tone)}
                    className={`rounded-lg border-2 border-[#3B1F16] px-2.5 py-1 text-[11px] font-extrabold ${
                      inkTone === tone ? 'bg-[#38BDF8] text-[#3B1F16]' : 'bg-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Name + Date of Photo (DOP) Strip */}
        {!signatureMode && (
          <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-3">
            <label className="flex cursor-pointer items-center gap-2 font-display text-xs font-extrabold text-[#3B1F16]">
              <input
                type="checkbox"
                checked={showNameDate}
                onChange={(e) => setShowNameDate(e.target.checked)}
                className="h-4 w-4 accent-[#FF5470]"
              />
              Add Name &amp; Date of Photo (DOP) Strip at Bottom
            </label>
            {showNameDate && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="min-w-0 text-[11px] font-extrabold">
                  Candidate Name
                  <input
                    type="text"
                    value={candidateName}
                    onChange={(e) => setCandidateName(e.target.value)}
                    placeholder="ANANYA SHARMA"
                    className="comic-input mt-1 w-full min-w-0 px-2.5 py-1 text-xs"
                  />
                </label>
                <label className="min-w-0 text-[11px] font-extrabold">
                  Date of Photo (DOP)
                  <input
                    type="text"
                    value={photoDate}
                    onChange={(e) => setPhotoDate(e.target.value)}
                    placeholder="27-12-2026"
                    className="comic-input mt-1 w-full min-w-0 px-2.5 py-1 text-xs"
                  />
                </label>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Workspace: Interactive Stage, Live Verification & Print Sheet */}
      <div className="min-w-0 space-y-6 lg:col-span-7">
        {/* Framing Canvas Card */}
        <div className="comic-card min-w-0 bg-white p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="font-display text-sm font-extrabold text-[#3B1F16]">
              Drag photo inside the box to line up your face
            </span>
            <span className="rounded-full border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-0.5 text-xs font-extrabold text-[#3B1F16]">
              Output: {pixelDims.widthPx} × {pixelDims.heightPx} px ({pixelDims.widthMm} × {pixelDims.heightMm} mm)
            </span>
          </div>

          <div className="checkerboard-bg flex min-h-[280px] w-full items-center justify-center overflow-hidden rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
            <canvas
              ref={stageCanvasRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              className="max-w-full cursor-grab touch-none rounded-lg border-2 border-[#3B1F16] shadow-[4px_4px_0_#3B1F16] active:cursor-grabbing"
            />
          </div>

          {/* Live KB & DPI Verification Badge */}
          <div
            className={`mt-4 rounded-2xl border-[2.5px] border-[#3B1F16] p-3.5 ${
              verifiedExport?.inRange ? 'bg-[#DCFCE7]' : 'bg-[#FEF3C7]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-sm font-extrabold text-[#3B1F16]">
                {verifiedExport?.inRange ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-[#15803D]" />
                ) : (
                  <AlertTriangle className="h-5 w-5 shrink-0 text-[#B45309]" />
                )}
                <span>
                  {isVerifying
                    ? 'Checking exact KB & DPI header...'
                    : verifiedExport?.inRange
                      ? 'Portal-Ready! Exact KB & DPI Verified'
                      : 'Check File Size Range'}
                </span>
              </div>

              {verifiedExport && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold">
                  <span className="rounded-full border-2 border-[#3B1F16] bg-white px-2.5 py-0.5">
                    {verifiedExport.sizeKB} KB (Target {minKB}–{maxKB} KB)
                  </span>
                  <span className="rounded-full border-2 border-[#3B1F16] bg-[#FFD23F] px-2.5 py-0.5">
                    {verifiedDpi ?? specDpi} DPI JFIF
                  </span>
                  <span className="rounded-full border-2 border-[#3B1F16] bg-white px-2.5 py-0.5">
                    Q {Math.round(verifiedExport.qualityUsed * 100)}%
                  </span>
                </div>
              )}
            </div>
            {verifiedExport?.padded && (
              <p className="mt-1.5 text-[11px] font-bold text-[#14532D]">
                Smart min-KB floor active: added clean JPEG metadata padding so strict portals never reject this crisp photo for being too small!
              </p>
            )}
          </div>

          {/* Primary Single Photo Download Buttons */}
          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleDownloadJpg}
              className="comic-btn comic-btn-primary flex-1 text-sm"
            >
              <Download className="h-4 w-4 shrink-0" />
              Download Verified JPG ({verifiedExport ? `${verifiedExport.sizeKB} KB` : `${specDpi} DPI`})
            </button>
            <button
              type="button"
              onClick={handleDownloadPng}
              className="comic-btn comic-btn-white text-sm"
            >
              <Download className="h-4 w-4 shrink-0" />
              Save Crisp PNG
            </button>
          </div>
        </div>

        {/* Printable Multi-Copy Sheet Card */}
        <div className="comic-card-yellow min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-display text-lg font-extrabold text-[#3B1F16]">
              <Printer className="h-5 w-5 text-[#FF5470]" />
              Printable Multi-Copy Sheet (4×6 in or A4)
            </h3>
            <span className="rounded-full border-2 border-[#3B1F16] bg-white px-2.5 py-0.5 text-xs font-extrabold">
              {sheetLayout.totalCopies} Copies • {sheetLayout.cols}×{sheetLayout.rows} Grid
            </span>
          </div>

          <p className="mt-1 text-xs font-bold text-[#5C3629]">
            Print at home or any photo kiosk at <strong>100% / Actual Size</strong> — faint trim lines show exactly where to cut!
          </p>

          <div className="mt-3 grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
            <div className="min-w-0 space-y-3 sm:col-span-6">
              <div>
                <p className="mb-1 text-[11px] font-extrabold uppercase text-[#FF5470]">Paper Size</p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSheetKey('4x6')}
                    className={`rounded-xl border-2 border-[#3B1F16] px-3 py-1.5 text-xs font-extrabold ${
                      sheetKey === '4x6' ? 'bg-[#57CC99]' : 'bg-white'
                    }`}
                  >
                    4×6 in Photo Paper
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetKey('a4')}
                    className={`rounded-xl border-2 border-[#3B1F16] px-3 py-1.5 text-xs font-extrabold ${
                      sheetKey === 'a4' ? 'bg-[#57CC99]' : 'bg-white'
                    }`}
                  >
                    A4 Paper
                  </button>
                </div>
              </div>

              <div>
                <p className="mb-1 text-[11px] font-extrabold uppercase text-[#FF5470]">Copies on Sheet</p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    [0, 'Auto Max'],
                    [4, '4'],
                    [6, '6'],
                    [8, '8'],
                  ].map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setMaxCopies(val as number)}
                      className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-xs font-extrabold ${
                        maxCopies === val ? 'bg-[#FFB8D9]' : 'bg-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadSheetPng}
                  className="comic-btn comic-btn-green text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Sheet PNG (300 DPI)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSheetPdf}
                  className="comic-btn comic-btn-sky text-xs"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Print-Scaled PDF
                </button>
              </div>
            </div>

            <div className="flex min-w-0 flex-col items-center justify-center rounded-2xl border-2 border-[#3B1F16] bg-white p-3 sm:col-span-6">
              <canvas
                ref={sheetPreviewRef}
                className="max-w-full rounded border border-[#CBD5E1] shadow-sm"
              />
              <span className="mt-1.5 text-[10px] font-extrabold text-[#6B4436]">
                {sheetLayout.sheetWidthMm} × {sheetLayout.sheetHeightMm} mm ({sheetLayout.orientation})
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
