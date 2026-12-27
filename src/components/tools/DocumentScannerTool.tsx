import React, { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Download,
  FilePlus2,
  FileText,
  Receipt,
  RotateCcw,
  Scan,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { bytesToBlob, canvasToBlob, downloadBlob, loadImageFromBlob } from '@/lib/download';
import { bitmapToCanvas, canvasToBitmap } from '@/lib/engines/formats';
import { type Point2D, solveHomography } from '@/lib/engines/homography';
import {
  buildMultiPagePdf,
  detectDocumentQuad,
  DOCUMENT_ASPECT_PRESETS,
  flattenAndEnhanceDocument,
  type DocumentAspectPreset,
  type DocumentScanMode,
} from '@/lib/engines/documentScanner';

interface ScannedPage {
  id: string;
  name: string;
  modeLabel: string;
  width: number;
  height: number;
  dataUrl: string;
}

const SCAN_MODES: Array<{ id: DocumentScanMode; label: string; hint: string }> = [
  { id: 'whiteboard', label: 'Whiteboard Clean', hint: 'Erases glare & shadows, keeps marker colors bright' },
  { id: 'receipt-bw', label: 'Crisp Receipt B&W', hint: 'Sharp black text on spotless white paper' },
  { id: 'magic-color', label: 'Magic Color', hint: 'Bright flatbed color scan with crisp text' },
  { id: 'original', label: 'Original Color', hint: 'Flattened straight with original lighting' },
];

/**
 * Generates a tilted whiteboard photo on a wall with realistic room-lighting gradient,
 * glare patch, and colorful dry-erase marker notes for instant 1-click testing.
 */
function createWhiteboardSampleCanvas(): {
  canvas: HTMLCanvasElement;
  suggestedPins: [Point2D, Point2D, Point2D, Point2D];
} {
  const w = 900;
  const h = 620;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Warm classroom wall backdrop
  const wallGrad = ctx.createLinearGradient(0, 0, w, h);
  wallGrad.addColorStop(0, '#5C4033');
  wallGrad.addColorStop(1, '#3B2820');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, w, h);

  // Draw crisp whiteboard content on a flat offscreen canvas first, then warp it into perspective!
  const flatW = 720;
  const flatH = 420;
  const flat = document.createElement('canvas');
  flat.width = flatW;
  flat.height = flatH;
  const fctx = flat.getContext('2d')!;

  // Board surface with heavy left-to-right shadow + warm tint so Whiteboard Clean shines
  const bg = fctx.createLinearGradient(0, 0, flatW, flatH);
  bg.addColorStop(0, '#B8B5AA');
  bg.addColorStop(0.55, '#DFDDD5');
  bg.addColorStop(1, '#EBE8DF');
  fctx.fillStyle = bg;
  fctx.fillRect(0, 0, flatW, flatH);

  // Soft overhead glare spot
  const glare = fctx.createRadialGradient(540, 110, 10, 540, 110, 160);
  glare.addColorStop(0, 'rgba(255,255,255,0.55)');
  glare.addColorStop(1, 'rgba(255,255,255,0)');
  fctx.fillStyle = glare;
  fctx.fillRect(0, 0, flatW, flatH);

  // Aluminum border trim
  fctx.strokeStyle = '#64748B';
  fctx.lineWidth = 10;
  fctx.strokeRect(5, 5, flatW - 10, flatH - 10);

  // Colorful dry-erase marker drawings & class notes
  fctx.fillStyle = '#1D4ED8';
  fctx.font = 'bold 34px Fredoka, sans-serif';
  fctx.fillText('Sprint Ideas & PigTure Roadmap', 44, 72);
  fctx.strokeStyle = '#1D4ED8';
  fctx.lineWidth = 4;
  fctx.beginPath();
  fctx.moveTo(42, 84);
  fctx.lineTo(548, 84);
  fctx.stroke();

  // Bullet points in black & green marker
  fctx.fillStyle = '#1E293B';
  fctx.font = 'bold 23px Nunito, sans-serif';
  fctx.fillText('1. Flatten crooked boards in 1 click', 48, 142);
  fctx.fillText('2. Wipe away shadows & glare', 48, 186);
  fctx.fillStyle = '#047857';
  fctx.fillText('3. Keep colorful markers vivid!', 48, 230);
  fctx.fillStyle = '#DC2626';
  fctx.fillText('4. Export clean multi-page PDF', 48, 274);

  // Red & Blue box diagram on right
  fctx.strokeStyle = '#DC2626';
  fctx.lineWidth = 5;
  fctx.strokeRect(476, 130, 196, 86);
  fctx.fillStyle = '#DC2626';
  fctx.font = 'bold 22px Fredoka, sans-serif';
  fctx.fillText('PHOTO -> SCAN', 494, 180);

  fctx.strokeStyle = '#047857';
  fctx.lineWidth = 5;
  fctx.beginPath();
  fctx.roundRect(476, 256, 196, 94, 16);
  fctx.stroke();
  fctx.fillStyle = '#047857';
  fctx.fillText('100% PRIVATE', 498, 300);
  fctx.font = 'bold 16px Nunito, sans-serif';
  fctx.fillText('Zero Uploads!', 520, 326);

  // Arrow between boxes
  fctx.strokeStyle = '#1E293B';
  fctx.lineWidth = 5;
  fctx.beginPath();
  fctx.moveTo(574, 218);
  fctx.lineTo(574, 250);
  fctx.stroke();

  // Bottom sketch banner
  fctx.fillStyle = '#7C3AED';
  fctx.font = 'bold 22px Fredoka, sans-serif';
  fctx.fillText('★ Drag pins onto board corners -> Clean!', 48, 358);

  // Perspective warp flat board onto skewed quad inside (w x h)
  const dstPins: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 135, y: 108 },
    { x: 785, y: 68 },
    { x: 828, y: 518 },
    { x: 88, y: 468 },
  ];
  const srcQuad: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: flatW - 1, y: 0 },
    { x: flatW - 1, y: flatH - 1 },
    { x: 0, y: flatH - 1 },
  ];

  // Draw skewed board via inverse homography sampling into main canvas
  const flatBmp = canvasToBitmap(flat);
  const bgBmp = canvasToBitmap(c);
  const invH = solveHomography(dstPins, srcQuad);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const denom = invH[6] * x + invH[7] * y + invH[8];
      if (Math.abs(denom) < 1e-8) continue;
      const sx = (invH[0] * x + invH[1] * y + invH[2]) / denom;
      const sy = (invH[3] * x + invH[4] * y + invH[5]) / denom;
      if (sx >= 0 && sy >= 0 && sx <= flatW - 1 && sy <= flatH - 1) {
        const ix = Math.round(sx);
        const iy = Math.round(sy);
        const sp = (iy * flatW + ix) * 4;
        const dp = (y * w + x) * 4;
        bgBmp.data[dp] = flatBmp.data[sp];
        bgBmp.data[dp + 1] = flatBmp.data[sp + 1];
        bgBmp.data[dp + 2] = flatBmp.data[sp + 2];
        bgBmp.data[dp + 3] = 255;
      }
    }
  }
  const finalCanvas = bitmapToCanvas(bgBmp);
  return {
    canvas: finalCanvas,
    suggestedPins: dstPins.map((p) => ({ x: p.x / w, y: p.y / h })) as [Point2D, Point2D, Point2D, Point2D],
  };
}

/**
 * Generates a tilted thermal cafe receipt on a dark wooden desk with uneven shadows
 * to showcase Crisp Receipt B&W (Bradley local adaptive thresholding).
 */
function createReceiptSampleCanvas(): {
  canvas: HTMLCanvasElement;
  suggestedPins: [Point2D, Point2D, Point2D, Point2D];
} {
  const w = 780;
  const h = 760;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Dark wooden cafe table
  const desk = ctx.createLinearGradient(0, 0, w, h);
  desk.addColorStop(0, '#4A3123');
  desk.addColorStop(1, '#2D1D14');
  ctx.fillStyle = desk;
  ctx.fillRect(0, 0, w, h);

  const flatW = 360;
  const flatH = 620;
  const flat = document.createElement('canvas');
  flat.width = flatW;
  flat.height = flatH;
  const fctx = flat.getContext('2d')!;

  // Unevenly lit receipt paper (dark diagonal shadow across lower-left)
  const paper = fctx.createLinearGradient(0, flatH, flatW, 0);
  paper.addColorStop(0, '#A5A096');
  paper.addColorStop(0.5, '#D8D4CA');
  paper.addColorStop(1, '#ECE9E1');
  fctx.fillStyle = paper;
  fctx.fillRect(0, 0, flatW, flatH);

  fctx.fillStyle = '#2B2B2B';
  fctx.textAlign = 'center';
  fctx.font = 'bold 26px monospace';
  fctx.fillText('OINK & BEAN CAFE', flatW / 2, 62);
  fctx.font = 'bold 15px monospace';
  fctx.fillText('42 BARNWOOD LANE · TABLE 7', flatW / 2, 92);
  fctx.fillText('--------------------------------', flatW / 2, 122);

  fctx.textAlign = 'left';
  fctx.font = 'bold 17px monospace';
  const rows: Array<[string, string]> = [
    ['1x Maple Oat Latte', '$5.50'],
    ['2x Pink Glazed Donut', '$7.00'],
    ['1x Berry Smoothie', '$6.25'],
    ['1x Crispy Croissant', '$4.75'],
    ['1x Iced Matcha', '$5.80'],
  ];
  rows.forEach(([item, price], idx) => {
    const y = 166 + idx * 42;
    fctx.fillText(item, 28, y);
    fctx.textAlign = 'right';
    fctx.fillText(price, flatW - 28, y);
    fctx.textAlign = 'left';
  });

  fctx.textAlign = 'center';
  fctx.fillText('--------------------------------', flatW / 2, 396);
  fctx.textAlign = 'left';
  fctx.font = 'bold 22px monospace';
  fctx.fillText('TOTAL', 28, 444);
  fctx.textAlign = 'right';
  fctx.fillText('$29.30', flatW - 28, 444);

  fctx.textAlign = 'center';
  fctx.font = 'bold 15px monospace';
  fctx.fillText('PAID BY CARD · **** 2486', flatW / 2, 498);
  fctx.fillText('THANK YOU! OINK AGAIN SOON!', flatW / 2, 540);

  // Barcode stripes
  for (let i = 0; i < 42; i++) {
    fctx.fillStyle = i % 3 === 0 ? '#222' : i % 2 === 0 ? '#333' : 'transparent';
    fctx.fillRect(74 + i * 5, 562, i % 4 === 0 ? 3 : 2, 36);
  }

  const dstPins: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 238, y: 78 },
    { x: 586, y: 112 },
    { x: 534, y: 694 },
    { x: 162, y: 642 },
  ];
  const srcQuad: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: flatW - 1, y: 0 },
    { x: flatW - 1, y: flatH - 1 },
    { x: 0, y: flatH - 1 },
  ];

  const flatBmp = canvasToBitmap(flat);
  const bgBmp = canvasToBitmap(c);
  const invH = solveHomography(dstPins, srcQuad);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const denom = invH[6] * x + invH[7] * y + invH[8];
      if (Math.abs(denom) < 1e-8) continue;
      const sx = (invH[0] * x + invH[1] * y + invH[2]) / denom;
      const sy = (invH[3] * x + invH[4] * y + invH[5]) / denom;
      if (sx >= 0 && sy >= 0 && sx <= flatW - 1 && sy <= flatH - 1) {
        const ix = Math.round(sx);
        const iy = Math.round(sy);
        const sp = (iy * flatW + ix) * 4;
        const dp = (y * w + x) * 4;
        bgBmp.data[dp] = flatBmp.data[sp];
        bgBmp.data[dp + 1] = flatBmp.data[sp + 1];
        bgBmp.data[dp + 2] = flatBmp.data[sp + 2];
        bgBmp.data[dp + 3] = 255;
      }
    }
  }

  return {
    canvas: bitmapToCanvas(bgBmp),
    suggestedPins: dstPins.map((p) => ({ x: p.x / w, y: p.y / h })) as [Point2D, Point2D, Point2D, Point2D],
  };
}

export const DocumentScannerTool: React.FC = () => {
  const [srcCanvas, setSrcCanvas] = useState<HTMLCanvasElement | null>(null);
  const [fileName, setFileName] = useState('whiteboard-scan.png');
  const [preset, setPreset] = useState<DocumentAspectPreset>('auto');
  const [scanMode, setScanMode] = useState<DocumentScanMode>('whiteboard');
  const [strength, setStrength] = useState(70);
  const [pins, setPins] = useState<[Point2D, Point2D, Point2D, Point2D]>([
    { x: 0.14, y: 0.14 },
    { x: 0.86, y: 0.14 },
    { x: 0.86, y: 0.86 },
    { x: 0.14, y: 0.86 },
  ]);
  const [activePin, setActivePin] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [draggingFile, setDraggingFile] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewDims, setPreviewDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [pages, setPages] = useState<ScannedPage[]>([]);
  const [exporting, setExporting] = useState(false);

  const pinCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadSourceCanvas = useCallback(
    (
      c: HTMLCanvasElement,
      name: string,
      opts?: {
        initialPins?: [Point2D, Point2D, Point2D, Point2D];
        mode?: DocumentScanMode;
        aspect?: DocumentAspectPreset;
      }
    ) => {
      setSrcCanvas(c);
      setFileName(name);
      if (opts?.mode) setScanMode(opts.mode);
      if (opts?.aspect) setPreset(opts.aspect);
      if (opts?.initialPins) {
        setPins(opts.initialPins);
        setStatusMsg('Sample loaded — drag any corner pin to use the 3× Zoom Loupe!');
      } else {
        // Automatically try 1-click Auto-Find Corners on newly uploaded photos
        const bmp = canvasToBitmap(c);
        const detected = detectDocumentQuad(bmp);
        setPins(detected.corners);
        setStatusMsg(
          detected.confidence === 'high'
            ? 'Auto-found document corners! Drag pins to fine-tune.'
            : 'Placed starter corners — drag the 4 yellow pins onto your page corners.'
        );
      }
    },
    []
  );

  usePendingImage((c, name) => loadSourceCanvas(c, name));

  const handleUploadFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const img = await loadImageFromBlob(file);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d')!.drawImage(img, 0, 0);
      loadSourceCanvas(c, file.name);
    } catch {
      setStatusMsg('Could not open that image file. Try a PNG, JPG, or WebP photo.');
    }
  };

  const handleLoadWhiteboardSample = () => {
    const sample = createWhiteboardSampleCanvas();
    loadSourceCanvas(sample.canvas, 'sprint-whiteboard.png', {
      initialPins: sample.suggestedPins,
      mode: 'whiteboard',
      aspect: 'auto',
    });
  };

  const handleLoadReceiptSample = () => {
    const sample = createReceiptSampleCanvas();
    loadSourceCanvas(sample.canvas, 'cafe-receipt.png', {
      initialPins: sample.suggestedPins,
      mode: 'receipt-bw',
      aspect: 'auto',
    });
  };

  const handleAutoFindCorners = () => {
    if (!srcCanvas) return;
    const bmp = canvasToBitmap(srcCanvas);
    const detected = detectDocumentQuad(bmp);
    setPins(detected.corners);
    setStatusMsg(
      detected.confidence === 'high'
        ? 'Found document corners cleanly! Drag any pin to fine-tune.'
        : detected.confidence === 'medium'
          ? 'Estimated edges — drag pins slightly if needed.'
          : 'Low contrast backdrop — placed starter frame so you can drag pins onto the corners.'
    );
  };

  // Draw interactive corner pins + floating 3× Zoom Magnifier Loupe while dragging!
  useEffect(() => {
    const view = pinCanvasRef.current;
    if (!srcCanvas || !view) return;
    const scaleFit = Math.min(560 / srcCanvas.width, 400 / srcCanvas.height, 1);
    view.width = Math.max(200, Math.round(srcCanvas.width * scaleFit));
    view.height = Math.max(160, Math.round(srcCanvas.height * scaleFit));
    const ctx = view.getContext('2d')!;
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.drawImage(srcCanvas, 0, 0, view.width, view.height);

    const pts = pins.map((p) => ({ x: p.x * view.width, y: p.y * view.height }));

    // Subtle shaded exterior mask outside the 4-corner quad
    ctx.save();
    ctx.fillStyle = 'rgba(59, 31, 22, 0.34)';
    ctx.beginPath();
    ctx.rect(0, 0, view.width, view.height);
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.restore();

    // Alignment grid lines inside the quad
    ctx.strokeStyle = 'rgba(255, 210, 63, 0.55)';
    ctx.lineWidth = 1.25;
    for (let i = 1; i <= 2; i++) {
      const t = i / 3;
      ctx.beginPath();
      ctx.moveTo(pts[0].x + (pts[3].x - pts[0].x) * t, pts[0].y + (pts[3].y - pts[0].y) * t);
      ctx.lineTo(pts[1].x + (pts[2].x - pts[1].x) * t, pts[1].y + (pts[2].y - pts[1].y) * t);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(pts[0].x + (pts[1].x - pts[0].x) * t, pts[0].y + (pts[1].y - pts[0].y) * t);
      ctx.lineTo(pts[3].x + (pts[2].x - pts[3].x) * t, pts[3].y + (pts[2].y - pts[3].y) * t);
      ctx.stroke();
    }

    // Crisp quad outline
    ctx.strokeStyle = '#FF5470';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    pts.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.closePath();
    ctx.stroke();

    // Corner pins
    const labels = ['TL', 'TR', 'BR', 'BL'];
    pts.forEach((p, idx) => {
      const isActive = activePin === idx;
      ctx.fillStyle = isActive ? '#FF5470' : '#FFD23F';
      ctx.strokeStyle = '#3B1F16';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isActive ? 14 : 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isActive ? '#FFFFFF' : '#3B1F16';
      ctx.font = 'bold 9px Fredoka, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labels[idx], p.x, p.y);
    });

    // Floating 3× Zoom Magnifier Loupe while dragging any corner pin!
    if (activePin !== null) {
      const pinNorm = pins[activePin];
      const pinView = pts[activePin];
      const loupeRadius = 56;
      const zoom = 3;

      // Auto-place loupe away from finger & safely inside canvas bounds
      let lx = pinView.x;
      let ly = pinView.y - loupeRadius - 30;
      if (ly - loupeRadius < 8) {
        ly = pinView.y + loupeRadius + 30;
      }
      if (ly + loupeRadius > view.height - 8) {
        ly = Math.max(loupeRadius + 8, Math.min(view.height - loupeRadius - 8, pinView.y));
        lx = pinView.x > view.width * 0.5 ? pinView.x - loupeRadius - 34 : pinView.x + loupeRadius + 34;
      }
      lx = Math.max(loupeRadius + 8, Math.min(view.width - loupeRadius - 8, lx));
      ly = Math.max(loupeRadius + 8, Math.min(view.height - loupeRadius - 8, ly));

      const srcX = pinNorm.x * srcCanvas.width;
      const srcY = pinNorm.y * srcCanvas.height;
      // Source crop window corresponding to 3× zoom relative to displayed canvas scale
      const srcHalf = (loupeRadius / scaleFit) / zoom;

      ctx.save();
      // Drop shadow
      ctx.beginPath();
      ctx.arc(lx + 3, ly + 4, loupeRadius + 3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(59, 31, 22, 0.35)';
      ctx.fill();

      // Clip circle & draw zoomed pixels
      ctx.beginPath();
      ctx.arc(lx, ly, loupeRadius, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#FFF9F2';
      ctx.fillRect(lx - loupeRadius, ly - loupeRadius, loupeRadius * 2, loupeRadius * 2);
      ctx.drawImage(
        srcCanvas,
        srcX - srcHalf,
        srcY - srcHalf,
        srcHalf * 2,
        srcHalf * 2,
        lx - loupeRadius,
        ly - loupeRadius,
        loupeRadius * 2,
        loupeRadius * 2
      );

      // Precision crosshair reticle
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(lx - 18, ly);
      ctx.lineTo(lx + 18, ly);
      ctx.moveTo(lx, ly - 18);
      ctx.lineTo(lx, ly + 18);
      ctx.stroke();

      ctx.strokeStyle = '#FF5470';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(lx - 18, ly);
      ctx.lineTo(lx + 18, ly);
      ctx.moveTo(lx, ly - 18);
      ctx.lineTo(lx, ly + 18);
      ctx.stroke();
      ctx.restore();

      // Crisp comic border + 3x badge
      ctx.strokeStyle = '#3B1F16';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(lx, ly, loupeRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#FFD23F';
      ctx.strokeStyle = '#3B1F16';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(lx - 26, ly + loupeRadius - 14, 52, 20, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#3B1F16';
      ctx.font = 'bold 10px Fredoka, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`3× ${labels[activePin]}`, lx, ly + loupeRadius - 4);
    }
  }, [srcCanvas, pins, activePin]);

  // Render live flattened + cleaned preview
  useEffect(() => {
    if (!srcCanvas) return;
    const timer = setTimeout(() => {
      const maxPrev = 640;
      const scale = Math.min(1, maxPrev / Math.max(srcCanvas.width, srcCanvas.height));
      const pw = Math.max(64, Math.round(srcCanvas.width * scale));
      const ph = Math.max(64, Math.round(srcCanvas.height * scale));
      const tmp = document.createElement('canvas');
      tmp.width = pw;
      tmp.height = ph;
      tmp.getContext('2d')!.drawImage(srcCanvas, 0, 0, pw, ph);

      const bmp = canvasToBitmap(tmp);
      const res = flattenAndEnhanceDocument(bmp, pins, {
        preset,
        mode: scanMode,
        strength: strength / 100,
        maxSide: 640,
        sampling: activePin !== null ? 'bilinear' : 'bicubic',
      });
      const outCanvas = bitmapToCanvas(res.bitmap);
      setPreviewDims({ w: res.width, h: res.height });
      setPreviewUrl(outCanvas.toDataURL('image/png'));
    }, activePin !== null ? 25 : 70);
    return () => clearTimeout(timer);
  }, [srcCanvas, pins, preset, scanMode, strength, activePin]);

  const renderFullResPage = useCallback((): { canvas: HTMLCanvasElement; width: number; height: number } | null => {
    if (!srcCanvas) return null;
    const bmp = canvasToBitmap(srcCanvas);
    const res = flattenAndEnhanceDocument(bmp, pins, {
      preset,
      mode: scanMode,
      strength: strength / 100,
      maxSide: 1600,
      sampling: 'bicubic',
    });
    return {
      canvas: bitmapToCanvas(res.bitmap),
      width: res.width,
      height: res.height,
    };
  }, [srcCanvas, pins, preset, scanMode, strength]);

  const handleDownloadCurrentPng = async () => {
    const rendered = renderFullResPage();
    if (!rendered) return;
    setExporting(true);
    try {
      const blob = await canvasToBlob(rendered.canvas, 'image/png');
      const base = fileName.replace(/\.[^.]+$/, '');
      downloadBlob(blob, `${base}-scanned-${scanMode}.png`);
    } finally {
      setExporting(false);
    }
  };

  const handleAddToQueue = () => {
    const rendered = renderFullResPage();
    if (!rendered) return;
    const modeInfo = SCAN_MODES.find((m) => m.id === scanMode);
    const page: ScannedPage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: fileName.replace(/\.[^.]+$/, ''),
      modeLabel: modeInfo?.label ?? scanMode,
      width: rendered.width,
      height: rendered.height,
      dataUrl: rendered.canvas.toDataURL('image/jpeg', 0.92),
    };
    setPages((prev) => [...prev, page]);
    setStatusMsg(`Added Page ${pages.length + 1} to your PDF scan stack!`);
  };

  const movePage = (index: number, delta: -1 | 1) => {
    setPages((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removePage = (id: string) => {
    setPages((prev) => prev.filter((p) => p.id !== id));
  };

  const handleDownloadPdf = async () => {
    setExporting(true);
    try {
      let exportPages = pages;
      if (exportPages.length === 0) {
        const rendered = renderFullResPage();
        if (!rendered) return;
        exportPages = [
          {
            id: 'single',
            name: fileName.replace(/\.[^.]+$/, ''),
            modeLabel: scanMode,
            width: rendered.width,
            height: rendered.height,
            dataUrl: rendered.canvas.toDataURL('image/jpeg', 0.92),
          },
        ];
      }
      const pdfBytes = buildMultiPagePdf(
        exportPages.map((p) => ({
          dataUrl: p.dataUrl,
          width: p.width,
          height: p.height,
          imageType: 'JPEG',
        }))
      );
      downloadBlob(
        bytesToBlob(pdfBytes, 'application/pdf'),
        exportPages.length > 1
          ? `pigture-scanned-${exportPages.length}-pages.pdf`
          : `${exportPages[0].name}-scan.pdf`
      );
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadQueueZip = async () => {
    if (pages.length === 0) return;
    setExporting(true);
    try {
      const zip = new JSZip();
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        const resp = await fetch(p.dataUrl);
        const blob = await resp.blob();
        zip.file(`page-${String(i + 1).padStart(2, '0')}-${p.name}.jpg`, blob);
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, `pigture-scans-${pages.length}-pages.zip`);
    } finally {
      setExporting(false);
    }
  };

  if (!srcCanvas) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDraggingFile(true);
        }}
        onDragLeave={() => setDraggingFile(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDraggingFile(false);
          handleUploadFile(e.dataTransfer.files?.[0]);
        }}
        className={`comic-card relative flex flex-col items-center justify-center p-6 text-center transition-colors sm:p-10 ${
          draggingFile ? 'bg-[#FFE4F0] ring-4 ring-[#FF5470]' : 'bg-[#FFF9F2]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            handleUploadFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border-[3px] border-[#3B1F16] bg-[#FFD23F] shadow-[3px_3px_0_#3B1F16]">
          <Scan className="h-7 w-7 text-[#3B1F16]" />
        </div>

        <p className="font-display text-lg font-bold text-[#3B1F16] sm:text-xl">
          Drop a crooked whiteboard, receipt, or worksheet photo!
        </p>
        <p className="mt-1 max-w-lg text-sm font-semibold text-[#6B4436]">
          Flatten perspective with a 3× Zoom Corner Loupe, wipe out shadows &amp; glare while keeping colored markers vivid, and save PNG or multi-page PDF right on your device.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="comic-btn comic-btn-primary text-sm"
          >
            <Upload className="h-4 w-4" />
            Pick a Photo
          </button>

          <button
            type="button"
            onClick={handleLoadWhiteboardSample}
            className="comic-btn comic-btn-yellow text-sm"
          >
            <Sparkles className="h-4 w-4" />
            Try Whiteboard Sample
          </button>

          <button
            type="button"
            onClick={handleLoadReceiptSample}
            className="comic-btn comic-btn-sky text-sm"
          >
            <Receipt className="h-4 w-4" />
            Try Receipt Sample
          </button>
        </div>

        {statusMsg && (
          <p className="mt-3 rounded-xl border-2 border-[#3B1F16] bg-[#FEE2E2] px-3 py-1.5 text-xs font-bold text-[#991B1B]">
            {statusMsg}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="comic-card flex min-w-0 flex-wrap items-center justify-between gap-3 bg-white p-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAutoFindCorners}
            className="comic-btn comic-btn-yellow px-3 py-1.5 text-xs"
          >
            <Wand2 className="h-3.5 w-3.5" /> Auto-Find Corners
          </button>
          <button
            type="button"
            onClick={() =>
              setPins([
                { x: 0.08, y: 0.08 },
                { x: 0.92, y: 0.08 },
                { x: 0.92, y: 0.92 },
                { x: 0.08, y: 0.92 },
              ])
            }
            className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset Pins
          </button>
          <label className="comic-btn comic-btn-sky cursor-pointer px-3 py-1.5 text-xs">
            <Upload className="h-3.5 w-3.5" /> Load Another Photo
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handleUploadFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={handleLoadReceiptSample}
            className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
          >
            <Receipt className="h-3.5 w-3.5" /> Receipt Sample
          </button>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAddToQueue}
            className="comic-btn comic-btn-pink px-3.5 py-2 text-xs"
          >
            <FilePlus2 className="h-4 w-4" />
            Add Page to PDF ({pages.length})
          </button>
          <button
            type="button"
            onClick={handleDownloadCurrentPng}
            disabled={exporting}
            className="comic-btn comic-btn-white px-3.5 py-2 text-xs"
          >
            <Download className="h-4 w-4" /> Save PNG
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={exporting}
            className="comic-btn comic-btn-primary px-3.5 py-2 text-xs"
          >
            <FileText className="h-4 w-4" />
            {pages.length > 1 ? `Download ${pages.length}-Page PDF` : 'Save PDF'}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] px-4 py-2 text-xs font-extrabold text-[#3B1F16]">
          {statusMsg}
        </div>
      )}

      {/* Dual Interactive Canvases: Source with 3× Zoom Loupe + Live Cleaned Scan */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="comic-card min-w-0 bg-white p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-sm font-extrabold text-[#3B1F16]">
              1. Drag Corner Pins (3× Zoom Loupe pops up while dragging!)
            </p>
            <span className="rounded-full border border-[#3B1F16] bg-[#FFF0F6] px-2.5 py-0.5 text-[11px] font-extrabold text-[#3B1F16]">
              {activePin !== null ? '3× Loupe Active' : 'TL · TR · BR · BL'}
            </span>
          </div>
          <div className="checkerboard-bg flex items-center justify-center overflow-hidden rounded-2xl border-2 border-[#3B1F16] p-2">
            <canvas
              ref={pinCanvasRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                const mx = (e.clientX - rect.left) / rect.width;
                const my = (e.clientY - rect.top) / rect.height;
                let nearest = -1;
                let minD = 0.14;
                pins.forEach((p, idx) => {
                  const d = Math.hypot(p.x - mx, p.y - my);
                  if (d < minD) {
                    minD = d;
                    nearest = idx;
                  }
                });
                setActivePin(nearest >= 0 ? nearest : null);
              }}
              onPointerMove={(e) => {
                if (activePin === null) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const mx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const my = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                setPins((prev) => {
                  const next = [...prev] as [Point2D, Point2D, Point2D, Point2D];
                  next[activePin] = { x: mx, y: my };
                  return next;
                });
              }}
              onPointerUp={() => setActivePin(null)}
              onPointerCancel={() => setActivePin(null)}
              className="max-w-full cursor-grab touch-none rounded-lg"
            />
          </div>
        </div>

        <div className="comic-card-pink min-w-0 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-sm font-extrabold text-[#3B1F16]">
              2. Live Flattened &amp; Cleaned Scan
            </p>
            {previewDims.w > 0 && (
              <span className="rounded-full border border-[#3B1F16] bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#3B1F16]">
                {previewDims.w} × {previewDims.h} px preview
              </span>
            )}
          </div>
          <div className="checkerboard-bg flex min-h-[280px] items-center justify-center overflow-hidden rounded-2xl border-2 border-[#3B1F16] p-2">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Flattened document scan preview"
                className="max-h-[400px] max-w-full rounded-lg object-contain shadow-sm"
              />
            ) : (
              <p className="font-display text-sm font-bold text-[#6B4436]">Flattening &amp; cleaning…</p>
            )}
          </div>
        </div>
      </div>

      {/* Scan Cleanup Mode + Shape Preset Controls */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="comic-card min-w-0 space-y-3 bg-white p-4 lg:col-span-7">
          <p className="font-display text-sm font-extrabold text-[#3B1F16]">
            Scan Look (Erase Shadows, Glare &amp; Paper Grain)
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {SCAN_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setScanMode(m.id)}
                className={`rounded-2xl border-2 border-[#3B1F16] p-3 text-left transition-colors ${
                  scanMode === m.id
                    ? 'bg-[#FFD23F] shadow-[3px_3px_0_#3B1F16]'
                    : 'bg-[#FFF9F2] hover:bg-[#FFE4F0]'
                }`}
              >
                <p className="font-display text-xs font-extrabold text-[#3B1F16] sm:text-sm">{m.label}</p>
                <p className="mt-0.5 text-[11px] font-semibold text-[#5C3629]">{m.hint}</p>
              </button>
            ))}
          </div>

          {scanMode !== 'original' && (
            <div className="pt-1">
              <div className="flex items-center justify-between text-xs font-extrabold text-[#3B1F16]">
                <span>Cleanup Strength</span>
                <span>{strength}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                value={strength}
                onChange={(e) => setStrength(Number(e.target.value))}
                className="pig-slider mt-1"
              />
            </div>
          )}
        </div>

        <div className="comic-card min-w-0 space-y-3 bg-white p-4 lg:col-span-5">
          <p className="font-display text-sm font-extrabold text-[#3B1F16]">
            Page Shape (Auto or Paper Preset)
          </p>
          <div className="flex flex-wrap gap-2">
            {DOCUMENT_ASPECT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`comic-btn px-3 py-1.5 text-xs ${
                  preset === p.id ? 'comic-btn-pink' : 'comic-btn-white'
                }`}
              >
                {p.shortLabel}
              </button>
            ))}
          </div>
          <p className="text-xs font-semibold text-[#6B4436]">
            <strong>Auto</strong> estimates the true width-to-height ratio right from your 4 corner pins — or snap straight to A4, US Letter, Long Receipt, 16:9 Whiteboard, or Business Card.
          </p>
        </div>
      </div>

      {/* Multi-Page PDF Queue */}
      <div className="comic-card-yellow min-w-0 space-y-3 p-4 sm:p-5">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-base font-extrabold text-[#3B1F16]">
              Multi-Page Scan Stack ({pages.length} {pages.length === 1 ? 'Page' : 'Pages'})
            </h3>
            <p className="text-xs font-semibold text-[#5C3629]">
              Scan multiple receipts, notebook pages, or whiteboard panels, reorder them, and export one combined PDF!
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAddToQueue}
              className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
            >
              <FilePlus2 className="h-3.5 w-3.5" /> + Add Current Page
            </button>
            {pages.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadQueueZip}
                  disabled={exporting}
                  className="comic-btn comic-btn-sky px-3 py-1.5 text-xs"
                >
                  <Archive className="h-3.5 w-3.5" /> All Pages ZIP
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={exporting}
                  className="comic-btn comic-btn-green px-3.5 py-1.5 text-xs"
                >
                  <FileText className="h-3.5 w-3.5" /> Export Combined PDF
                </button>
              </>
            )}
          </div>
        </div>

        {pages.length === 0 ? (
          <p className="rounded-xl border-2 border-dashed border-[#3B1F16]/40 bg-white/80 p-3 text-xs font-bold text-[#6B4436]">
            No pages stacked yet — click <strong>Add Page to PDF</strong> above whenever a scan looks great, or hit <strong>Save PDF</strong> right away for a quick 1-page PDF.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {pages.map((pg, idx) => (
              <div
                key={pg.id}
                data-scan-page-id={pg.id}
                className="flex min-w-0 flex-col justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-white p-3"
              >
                <div className="flex items-center justify-between gap-1 text-xs font-extrabold text-[#3B1F16]">
                  <span className="rounded-full border border-[#3B1F16] bg-[#FFD23F] px-2 py-0.5 text-[11px]">
                    Page {idx + 1}
                  </span>
                  <span className="truncate text-[11px] text-[#6B4436]">{pg.modeLabel}</span>
                </div>
                <div className="checkerboard-bg flex h-28 items-center justify-center overflow-hidden rounded-xl border border-[#3B1F16]/40 p-1">
                  <img src={pg.dataUrl} alt={`Scanned page ${idx + 1}`} className="max-h-full max-w-full object-contain" />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-[#6B4436]">
                    {pg.width}×{pg.height}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => movePage(idx, -1)}
                      disabled={idx === 0}
                      aria-label={`Move Page ${idx + 1} earlier`}
                      className="rounded-lg border border-[#3B1F16] bg-[#FFF9F2] p-1 disabled:opacity-40"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => movePage(idx, 1)}
                      disabled={idx === pages.length - 1}
                      aria-label={`Move Page ${idx + 1} later`}
                      className="rounded-lg border border-[#3B1F16] bg-[#FFF9F2] p-1 disabled:opacity-40"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removePage(pg.id)}
                      aria-label={`Remove Page ${idx + 1}`}
                      className="rounded-lg border border-[#3B1F16] bg-[#FEE2E2] p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
