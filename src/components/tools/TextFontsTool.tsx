import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Type,
  FileSearch,
  Upload,
  Move,
  Maximize2,
  AlignCenter,
  MessageCircle,
  Square,
  Sparkles,
  Image as ImageIcon,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, loadImageFromBlob } from '@/lib/download';
import {
  glyphToSvg,
  inspectFontBuffer,
  textToVectorData,
  textToVectorSvg,
  type FontInspectionResult,
  type GlyphSummary,
} from '@/lib/engines/fontInspector';
import {
  DIALOG_PRESETS,
  MIN_BOX_HEIGHT,
  MIN_BOX_WIDTH,
  applyDialogPreset,
  clampBoxGeometryToCanvas,
  clampTextOffset,
  computeFitBoxToTextSize,
  createDefaultBoxGeometry,
  createDefaultBoxStyle,
  getCursorForHitTarget,
  getMaxBoxDimensions,
  getTextOffsetLimits,
  hitTestDialogCanvas,
  moveBoxByDelta,
  moveTextByDelta,
  resizeBoxByHandle,
  updateBoxDimensions,
  type BoxMode,
  type CustomImageFit,
  type DialogBoxGeometry,
  type DialogBoxStyle,
  type DragMode,
  type HitTarget,
  type TailDirection,
  type TextMetricsBox,
} from '@/lib/engines/dialogBox';
import {
  renderTextOverlayCanvas,
  type OverlayRenderParams,
  type TextStyleConfig,
} from '@/lib/engines/dialogBoxRenderer';

type ExportFormat = 'png' | 'jpeg' | 'webp';

interface DragSession {
  pointerId: number;
  target: HitTarget;
  startPoint: { x: number; y: number };
  startGeometry: DialogBoxGeometry;
}

const DEFAULT_CANVAS_W = 900;
const DEFAULT_CANVAS_H = 500;

const TAIL_OPTIONS: { value: TailDirection; label: string }[] = [
  { value: 'bottom-left', label: 'Bottom-Left' },
  { value: 'bottom-right', label: 'Bottom-Right' },
  { value: 'top-left', label: 'Top-Left' },
  { value: 'top-right', label: 'Top-Right' },
  { value: 'none', label: 'No Tail' },
];

export const TextFontsTool: React.FC = () => {
  const [tab, setTab] = useState<'overlay' | 'inspector'>('overlay');

  // Background & export state
  const [bgCanvas, setBgCanvas] = useState<HTMLCanvasElement | null>(null);
  const [transparentBg, setTransparentBg] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('png');

  // Typography state (completely independent from boxWidth / boxHeight!)
  const [text, setText] = useState('OINK! PIGTURE PERFECT');
  const [fontFamily, setFontFamily] = useState('Fredoka');
  const [customFontName, setCustomFontName] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(56);
  const [curveRadius, setCurveRadius] = useState(0);
  const [letterSpacing, setLetterSpacing] = useState(2);
  const [lineHeight, setLineHeight] = useState(1.2);
  const [fill1, setFill1] = useState('#FFD23F');
  const [fill2, setFill2] = useState('#FF85B3');
  const [useGradient, setUseGradient] = useState(true);
  const [stroke1Color, setStroke1Color] = useState('#3B1F16');
  const [stroke1W, setStroke1W] = useState(7);
  const [stroke2Color, setStroke2Color] = useState('#FFFFFF');
  const [stroke2W, setStroke2W] = useState(4);
  const [shadowOffset, setShadowOffset] = useState(6);

  // Independent speech bubble / custom dialog box geometry & style state
  const [boxGeometry, setBoxGeometry] = useState<DialogBoxGeometry>(() =>
    createDefaultBoxGeometry(DEFAULT_CANVAS_W, DEFAULT_CANVAS_H)
  );
  const [boxStyle, setBoxStyle] = useState<DialogBoxStyle>(() => createDefaultBoxStyle());
  const [keepTextInsideBox, setKeepTextInsideBox] = useState(true);
  const [dragMode, setDragMode] = useState<DragMode>('auto');

  // Custom dialog box frame image state
  const [customBoxImage, setCustomBoxImage] = useState<HTMLImageElement | null>(null);
  const [customBoxImageName, setCustomBoxImageName] = useState<string | null>(null);
  const [customBoxImageError, setCustomBoxImageError] = useState<string | null>(null);

  // Measured text bounds & interactive canvas hover/drag state
  const [textMetrics, setTextMetrics] = useState<TextMetricsBox>({ width: 420, height: 74 });
  const textMetricsRef = useRef<TextMetricsBox>({ width: 420, height: 74 });
  const [hoveredTarget, setHoveredTarget] = useState<HitTarget>({ kind: 'none' });
  const [activeTarget, setActiveTarget] = useState<HitTarget>({ kind: 'none' });
  const dragSessionRef = useRef<DragSession | null>(null);

  const previewRef = useRef<HTMLCanvasElement>(null);
  const prevCanvasSizeRef = useRef<{ w: number; h: number }>({
    w: DEFAULT_CANVAS_W,
    h: DEFAULT_CANVAS_H,
  });

  // Font Inspector state
  const [inspection, setInspection] = useState<FontInspectionResult | null>(null);
  const [inspectorText, setInspectorText] = useState('PigTure!');
  const [selectedGlyph, setSelectedGlyph] = useState<GlyphSummary | null>(null);
  const [fontError, setFontError] = useState<string | null>(null);

  usePendingImage((c) => setBgCanvas(c));

  const canvasWidth = bgCanvas ? bgCanvas.width : DEFAULT_CANVAS_W;
  const canvasHeight = bgCanvas ? bgCanvas.height : DEFAULT_CANVAS_H;

  // Only adjust box geometry when the canvas dimensions themselves change (never when font size changes)
  useEffect(() => {
    const prev = prevCanvasSizeRef.current;
    if (prev.w === canvasWidth && prev.h === canvasHeight) return;
    const scaleX = canvasWidth / Math.max(1, prev.w);
    const scaleY = canvasHeight / Math.max(1, prev.h);
    prevCanvasSizeRef.current = { w: canvasWidth, h: canvasHeight };
    setBoxGeometry((g) =>
      clampBoxGeometryToCanvas(
        {
          boxX: Math.round(g.boxX * scaleX),
          boxY: Math.round(g.boxY * scaleY),
          boxWidth: Math.round(g.boxWidth * scaleX),
          boxHeight: Math.round(g.boxHeight * scaleY),
          textOffsetX: Math.round(g.textOffsetX * scaleX),
          textOffsetY: Math.round(g.textOffsetY * scaleY),
        },
        canvasWidth,
        canvasHeight,
        keepTextInsideBox,
        textMetricsRef.current
      )
    );
  }, [canvasWidth, canvasHeight, keepTextInsideBox]);

  const textStyle: TextStyleConfig = useMemo(
    () => ({
      text,
      fontFamily,
      fontSize,
      curveRadius,
      letterSpacing,
      lineHeight,
      fill1,
      fill2,
      useGradient,
      stroke1Color,
      stroke1W,
      stroke2Color,
      stroke2W,
      shadowOffset,
    }),
    [
      text,
      fontFamily,
      fontSize,
      curveRadius,
      letterSpacing,
      lineHeight,
      fill1,
      fill2,
      useGradient,
      stroke1Color,
      stroke1W,
      stroke2Color,
      stroke2W,
      shadowOffset,
    ]
  );

  const renderParams: OverlayRenderParams = useMemo(
    () => ({
      canvasWidth,
      canvasHeight,
      bgCanvas,
      transparentBg,
      textStyle,
      boxGeometry,
      boxStyle,
      customBoxImage,
    }),
    [
      canvasWidth,
      canvasHeight,
      bgCanvas,
      transparentBg,
      textStyle,
      boxGeometry,
      boxStyle,
      customBoxImage,
    ]
  );

  const renderOverlay = useCallback(() => {
    const c = previewRef.current;
    if (!c) return;
    if (c.width !== canvasWidth) c.width = canvasWidth;
    if (c.height !== canvasHeight) c.height = canvasHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const measured = renderTextOverlayCanvas(ctx, renderParams, {
      showOverlayGuides: true,
      hoveredTarget,
      activeTarget,
    });
    textMetricsRef.current = measured;
    setTextMetrics((prev) =>
      prev.width === measured.width && prev.height === measured.height ? prev : measured
    );
  }, [canvasWidth, canvasHeight, renderParams, hoveredTarget, activeTarget]);

  useEffect(() => {
    if (tab === 'overlay') renderOverlay();
  }, [tab, renderOverlay]);

  const handleCustomFontUpload = async (file: File) => {
    setFontError(null);
    try {
      const ab = await file.arrayBuffer();
      const faceName = `CustomFont_${Date.now()}`;
      const fontFace = new FontFace(faceName, ab.slice(0));
      await fontFace.load();
      document.fonts.add(fontFace);
      setCustomFontName(file.name);
      setFontFamily(faceName);

      try {
        const res = inspectFontBuffer(ab);
        setInspection(res);
        setSelectedGlyph(res.glyphs.find((g) => g.char && g.char.trim()) ?? res.glyphs[0] ?? null);
      } catch {
        setFontError(
          'Your font is ready for the comic canvas! To inspect individual letters in the Font Inspector, try a .ttf, .otf, or .woff file.'
        );
      }
    } catch (e) {
      setFontError(e instanceof Error ? e.message : 'Could not load that font file.');
    }
  };

  const handleCustomBoxImageUpload = async (file: File) => {
    setCustomBoxImageError(null);
    try {
      const img = await loadImageFromBlob(file);
      setCustomBoxImage(img);
      setCustomBoxImageName(file.name);
      setBoxStyle((prev) => ({
        ...prev,
        mode: 'custom',
        useCustomImage: true,
      }));
    } catch {
      setCustomBoxImageError('Could not load that image. Try a PNG, SVG, or WebP box frame!');
    }
  };

  const handleRemoveCustomBoxImage = () => {
    setCustomBoxImage(null);
    setCustomBoxImageName(null);
    setCustomBoxImageError(null);
    setBoxStyle((prev) => ({
      ...prev,
      useCustomImage: false,
    }));
  };

  // Convert pointer event coordinates to canvas pixel coordinates
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = previewRef.current;
    if (!c) return { x: 0, y: 0, scale: 1 };
    const rect = c.getBoundingClientRect();
    const scaleX = rect.width > 0 ? c.width / rect.width : 1;
    const scaleY = rect.height > 0 ? c.height / rect.height : 1;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      scale: Math.max(scaleX, scaleY),
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasPoint(e);
    const handleRadius = Math.max(18, Math.round(15 * pt.scale));
    const target = hitTestDialogCanvas(
      { x: pt.x, y: pt.y },
      boxGeometry,
      textMetricsRef.current,
      boxStyle.mode,
      dragMode,
      handleRadius
    );
    if (target.kind === 'none') return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragSessionRef.current = {
      pointerId: e.pointerId,
      target,
      startPoint: { x: pt.x, y: pt.y },
      startGeometry: boxGeometry,
    };
    setActiveTarget(target);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasPoint(e);
    const session = dragSessionRef.current;

    if (session && session.pointerId === e.pointerId) {
      e.preventDefault();
      const dx = pt.x - session.startPoint.x;
      const dy = pt.y - session.startPoint.y;

      if (session.target.kind === 'handle') {
        setBoxGeometry(
          resizeBoxByHandle(
            session.startGeometry,
            session.target.handle,
            dx,
            dy,
            canvasWidth,
            canvasHeight,
            keepTextInsideBox,
            textMetricsRef.current
          )
        );
      } else if (session.target.kind === 'box') {
        setBoxGeometry(
          moveBoxByDelta(session.startGeometry, dx, dy, canvasWidth, canvasHeight)
        );
      } else if (session.target.kind === 'text') {
        setBoxGeometry(
          moveTextByDelta(
            session.startGeometry,
            dx,
            dy,
            canvasWidth,
            canvasHeight,
            keepTextInsideBox,
            textMetricsRef.current,
            boxStyle.mode
          )
        );
      }
      return;
    }

    const handleRadius = Math.max(18, Math.round(15 * pt.scale));
    const nextHover = hitTestDialogCanvas(
      { x: pt.x, y: pt.y },
      boxGeometry,
      textMetricsRef.current,
      boxStyle.mode,
      dragMode,
      handleRadius
    );
    setHoveredTarget((prev) => {
      if (prev.kind === nextHover.kind) {
        if (prev.kind !== 'handle' || nextHover.kind !== 'handle') return prev;
        if (prev.handle === nextHover.handle) return prev;
      }
      return nextHover;
    });
  };

  const endDragSession = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const session = dragSessionRef.current;
    if (session && session.pointerId === e.pointerId) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      dragSessionRef.current = null;
      setActiveTarget({ kind: 'none' });
    }
  };

  const { maxWidth: maxBoxWidth, maxHeight: maxBoxHeight } = getMaxBoxDimensions(
    canvasWidth,
    canvasHeight
  );

  const textOffsetBounds = useMemo(() => {
    if (keepTextInsideBox && boxStyle.mode !== 'none') {
      const { maxX, maxY } = getTextOffsetLimits(
        boxGeometry.boxWidth,
        boxGeometry.boxHeight,
        textMetrics
      );
      return { minX: -maxX, maxX, minY: -maxY, maxY };
    }
    const halfW = Math.round(canvasWidth / 2);
    const halfH = Math.round(canvasHeight / 2);
    return { minX: -halfW, maxX: halfW, minY: -halfH, maxY: halfH };
  }, [
    keepTextInsideBox,
    boxStyle.mode,
    boxGeometry.boxWidth,
    boxGeometry.boxHeight,
    textMetrics,
    canvasWidth,
    canvasHeight,
  ]);

  const handleBoxWidthChange = (nextWidth: number) => {
    if (!Number.isFinite(nextWidth)) return;
    setBoxGeometry((prev) =>
      updateBoxDimensions(
        prev,
        nextWidth,
        prev.boxHeight,
        canvasWidth,
        canvasHeight,
        keepTextInsideBox,
        textMetricsRef.current
      )
    );
  };

  const handleBoxHeightChange = (nextHeight: number) => {
    if (!Number.isFinite(nextHeight)) return;
    setBoxGeometry((prev) =>
      updateBoxDimensions(
        prev,
        prev.boxWidth,
        nextHeight,
        canvasWidth,
        canvasHeight,
        keepTextInsideBox,
        textMetricsRef.current
      )
    );
  };

  const handleFitBoxToText = () => {
    const fitted = computeFitBoxToTextSize(
      textMetricsRef.current,
      canvasWidth,
      canvasHeight
    );
    setBoxGeometry((prev) =>
      updateBoxDimensions(
        prev,
        fitted.boxWidth,
        fitted.boxHeight,
        canvasWidth,
        canvasHeight,
        keepTextInsideBox,
        textMetricsRef.current
      )
    );
  };

  const handleTextOffsetChange = (nextOffsetX: number, nextOffsetY: number) => {
    setBoxGeometry((prev) => {
      const clamped = clampTextOffset(
        nextOffsetX,
        nextOffsetY,
        prev.boxWidth,
        prev.boxHeight,
        textMetricsRef.current,
        keepTextInsideBox && boxStyle.mode !== 'none',
        canvasWidth,
        canvasHeight,
        prev.boxX,
        prev.boxY
      );
      return {
        ...prev,
        textOffsetX: clamped.textOffsetX,
        textOffsetY: clamped.textOffsetY,
      };
    });
  };

  const handleKeepInsideToggle = (checked: boolean) => {
    setKeepTextInsideBox(checked);
    if (checked && boxStyle.mode !== 'none') {
      setBoxGeometry((prev) => {
        const clamped = clampTextOffset(
          prev.textOffsetX,
          prev.textOffsetY,
          prev.boxWidth,
          prev.boxHeight,
          textMetricsRef.current,
          true,
          canvasWidth,
          canvasHeight,
          prev.boxX,
          prev.boxY
        );
        return {
          ...prev,
          textOffsetX: clamped.textOffsetX,
          textOffsetY: clamped.textOffsetY,
        };
      });
    }
  };

  const handleSelectBoxMode = (mode: BoxMode) => {
    setBoxStyle((prev) => {
      if (mode === 'speech') {
        return {
          ...prev,
          mode: 'speech',
          useCustomImage: false,
          fillColor: prev.mode === 'speech' ? prev.fillColor : '#FFFFFF',
          fillOpacity: prev.mode === 'speech' ? prev.fillOpacity : 1,
          borderColor: prev.mode === 'speech' ? prev.borderColor : '#3B1F16',
          borderWidth: prev.mode === 'speech' ? prev.borderWidth : 6,
          cornerRadius: prev.mode === 'speech' ? prev.cornerRadius : 34,
          tailDirection: prev.mode === 'speech' ? prev.tailDirection : 'bottom-left',
        };
      }
      return { ...prev, mode };
    });
  };

  const handleCenterText = () => {
    setBoxGeometry((prev) => ({ ...prev, textOffsetX: 0, textOffsetY: 0 }));
  };

  const handleCenterBox = () => {
    setBoxGeometry((prev) => ({
      ...prev,
      boxX: Math.round(canvasWidth / 2),
      boxY: Math.round(canvasHeight / 2),
    }));
  };

  const exportOverlayImage = async () => {
    const offscreen = document.createElement('canvas');
    offscreen.width = canvasWidth;
    offscreen.height = canvasHeight;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    // Render cleanly WITHOUT interactive selection box or resize handles!
    const paramsForExport: OverlayRenderParams = {
      ...renderParams,
      transparentBg: exportFormat === 'jpeg' ? false : transparentBg,
    };
    renderTextOverlayCanvas(ctx, paramsForExport, { showOverlayGuides: false });

    const mime =
      exportFormat === 'jpeg'
        ? 'image/jpeg'
        : exportFormat === 'webp'
          ? 'image/webp'
          : 'image/png';
    const quality = exportFormat === 'png' ? undefined : 0.94;
    const blob = await canvasToBlob(offscreen, mime, quality);
    downloadBlob(blob, `pigture-typography.${exportFormat}`);
  };

  const exportGlyphPng = (g: GlyphSummary) => {
    const svg = glyphToSvg(g);
    const img = new Image();
    img.onload = async () => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      c.getContext('2d')!.drawImage(img, 0, 0, 512, 512);
      const blob = await canvasToBlob(c, 'image/png');
      downloadBlob(blob, `glyph-${g.name || g.index}.png`);
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  };

  const canvasCursor = getCursorForHitTarget(
    activeTarget.kind !== 'none' ? activeTarget : hoveredTarget,
    activeTarget.kind !== 'none'
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => setTab('overlay')}
          className={`comic-btn text-sm ${tab === 'overlay' ? 'comic-btn-primary' : 'comic-btn-white'}`}
        >
          <Type className="h-4 w-4" /> Comic &amp; Meme Text Maker
        </button>
        <button
          type="button"
          onClick={() => setTab('inspector')}
          className={`comic-btn text-sm ${tab === 'inspector' ? 'comic-btn-yellow' : 'comic-btn-white'}`}
        >
          <FileSearch className="h-4 w-4" /> Font Explorer &amp; SVG Outlines
        </button>
      </div>

      {tab === 'overlay' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Controls Column */}
          <div className="space-y-4 lg:col-span-5">
            {/* Section 1: Words & Font Styling */}
            <div className="comic-card space-y-4 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-extrabold text-[#3B1F16]">
                  1. Your Words &amp; Text Style
                </h2>
                <span className="rounded-full border-2 border-[#3B1F16] bg-[#FFF0F6] px-2.5 py-0.5 text-[11px] font-extrabold text-[#3B1F16]">
                  Font: {fontSize}px
                </span>
              </div>

              <textarea
                rows={2}
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-label="Your comic text"
                className="comic-input w-full text-sm"
                placeholder="Type your headline or meme caption..."
              />

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value)}
                  aria-label="Choose a font"
                  className="comic-input text-xs"
                >
                  <option value="Fredoka">Fredoka (Cartoon)</option>
                  <option value="Baloo 2">Baloo 2 (Chunky)</option>
                  <option value="Nunito">Nunito (Rounded)</option>
                  <option value="Impact">Impact (Meme)</option>
                  <option value="Georgia">Georgia (Display Serif)</option>
                  {customFontName && <option value={fontFamily}>Uploaded: {customFontName}</option>}
                </select>
                <label className="comic-btn comic-btn-sky cursor-pointer py-1.5 text-xs">
                  <Upload className="h-3.5 w-3.5" /> Load Font File
                  <input
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleCustomFontUpload(f);
                    }}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="font-size-slider" className="block text-xs font-extrabold">
                    Text Size: {fontSize}px
                  </label>
                  <input
                    id="font-size-slider"
                    data-testid="font-size-slider"
                    type="range"
                    min={20}
                    max={140}
                    value={fontSize}
                    onChange={(e) => setFontSize(Number(e.target.value))}
                    className="pig-slider"
                  />
                  {boxStyle.mode !== 'none' && (
                    <p className="mt-0.5 text-[10px] font-bold text-[#6B4436]">
                      Changes words only — box size stays put!
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="curve-slider" className="block text-xs font-extrabold">
                    Curve / Arch: {curveRadius}
                  </label>
                  <input
                    id="curve-slider"
                    type="range"
                    min={-100}
                    max={100}
                    value={curveRadius}
                    onChange={(e) => setCurveRadius(Number(e.target.value))}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label htmlFor="tracking-slider" className="block text-xs font-extrabold">
                    Letter Spacing: {letterSpacing}px
                  </label>
                  <input
                    id="tracking-slider"
                    type="range"
                    min={-4}
                    max={24}
                    value={letterSpacing}
                    onChange={(e) => setLetterSpacing(Number(e.target.value))}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label htmlFor="line-height-slider" className="block text-xs font-extrabold">
                    Line Spacing: {lineHeight}
                  </label>
                  <input
                    id="line-height-slider"
                    type="range"
                    min={0.9}
                    max={2}
                    step={0.05}
                    value={lineHeight}
                    onChange={(e) => setLineHeight(Number(e.target.value))}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label htmlFor="stroke1-slider" className="block text-xs font-extrabold">
                    Inner Outline: {stroke1W}px
                  </label>
                  <input
                    id="stroke1-slider"
                    type="range"
                    min={0}
                    max={20}
                    value={stroke1W}
                    onChange={(e) => setStroke1W(Number(e.target.value))}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label htmlFor="stroke2-slider" className="block text-xs font-extrabold">
                    Outer Outline: {stroke2W}px
                  </label>
                  <input
                    id="stroke2-slider"
                    type="range"
                    min={0}
                    max={16}
                    value={stroke2W}
                    onChange={(e) => setStroke2W(Number(e.target.value))}
                    className="pig-slider"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="shadow-slider" className="block text-xs font-extrabold">
                  Comic Drop Shadow: {shadowOffset}px
                </label>
                <input
                  id="shadow-slider"
                  type="range"
                  min={0}
                  max={22}
                  value={shadowOffset}
                  onChange={(e) => setShadowOffset(Number(e.target.value))}
                  className="pig-slider"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                <label className="flex items-center gap-1">
                  Color 1
                  <input
                    type="color"
                    value={fill1}
                    onChange={(e) => setFill1(e.target.value)}
                    className="h-7 w-9 rounded border-2 border-[#3B1F16]"
                  />
                </label>
                <label className="flex items-center gap-1">
                  Color 2
                  <input
                    type="color"
                    value={fill2}
                    onChange={(e) => setFill2(e.target.value)}
                    className="h-7 w-9 rounded border-2 border-[#3B1F16]"
                  />
                </label>
                <label className="flex items-center gap-1">
                  Outline 1
                  <input
                    type="color"
                    value={stroke1Color}
                    onChange={(e) => setStroke1Color(e.target.value)}
                    className="h-7 w-9 rounded border-2 border-[#3B1F16]"
                  />
                </label>
                <label className="flex items-center gap-1">
                  Outline 2
                  <input
                    type="color"
                    value={stroke2Color}
                    onChange={(e) => setStroke2Color(e.target.value)}
                    className="h-7 w-9 rounded border-2 border-[#3B1F16]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-4 text-xs font-bold">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={useGradient}
                    onChange={(e) => setUseGradient(e.target.checked)}
                    className="h-4 w-4 accent-[#FF5470]"
                  />
                  Color Blend
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={transparentBg}
                    onChange={(e) => setTransparentBg(e.target.checked)}
                    className="h-4 w-4 accent-[#FF5470]"
                  />
                  Clear Background
                </label>
              </div>
            </div>

            {/* Section 2: Bubble & Dialog Box Picker + Independent Resize + Text Positioning */}
            <div className="comic-card space-y-4 bg-white p-5">
              <div>
                <h2 className="font-display text-base font-extrabold text-[#3B1F16]">
                  2. Bubble &amp; Dialog Box
                </h2>
                <p className="text-xs font-bold text-[#6B4436]">
                  Pick a speech bubble or custom dialog box — resize it separately from your font and slide your words right inside!
                </p>
              </div>

              {/* 3-Mode Picker */}
              <div className="grid grid-cols-3 gap-2" role="group" aria-label="Bubble and Dialog Box mode">
                <button
                  type="button"
                  data-testid="box-mode-none"
                  onClick={() => handleSelectBoxMode('none')}
                  className={`comic-btn px-2 py-2 text-xs ${
                    boxStyle.mode === 'none' ? 'comic-btn-primary' : 'comic-btn-white'
                  }`}
                >
                  <Square className="h-3.5 w-3.5" /> No Box
                </button>
                <button
                  type="button"
                  data-testid="box-mode-speech"
                  onClick={() => handleSelectBoxMode('speech')}
                  className={`comic-btn px-2 py-2 text-xs ${
                    boxStyle.mode === 'speech' ? 'comic-btn-yellow' : 'comic-btn-white'
                  }`}
                >
                  <MessageCircle className="h-3.5 w-3.5" /> Speech Bubble
                </button>
                <button
                  type="button"
                  data-testid="box-mode-custom"
                  onClick={() => handleSelectBoxMode('custom')}
                  className={`comic-btn px-2 py-2 text-xs ${
                    boxStyle.mode === 'custom' ? 'comic-btn-pink' : 'comic-btn-white'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" /> Custom Dialog Box
                </button>
              </div>

              {boxStyle.mode !== 'none' && (
                <>
                  {/* Independent Box Width & Height Controls */}
                  <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
                        <Maximize2 className="h-3.5 w-3.5 text-[#FF5470]" />
                        Resize Box Separately
                      </span>
                      <button
                        type="button"
                        data-testid="fit-box-to-text-btn"
                        onClick={handleFitBoxToText}
                        className="comic-btn comic-btn-white px-2.5 py-1 text-[11px]"
                      >
                        Fit Box to Text
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <label htmlFor="box-width-slider" className="text-xs font-extrabold">
                            Box Width
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              aria-label="Box width in pixels"
                              data-testid="box-width-input"
                              min={MIN_BOX_WIDTH}
                              max={maxBoxWidth}
                              value={boxGeometry.boxWidth}
                              onChange={(e) => handleBoxWidthChange(Number(e.target.value))}
                              className="comic-input w-16 px-1.5 py-0.5 text-center text-xs"
                            />
                            <span className="text-[11px] font-bold">px</span>
                          </div>
                        </div>
                        <input
                          id="box-width-slider"
                          data-testid="box-width-slider"
                          type="range"
                          min={MIN_BOX_WIDTH}
                          max={maxBoxWidth}
                          value={boxGeometry.boxWidth}
                          onChange={(e) => handleBoxWidthChange(Number(e.target.value))}
                          className="pig-slider"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <label htmlFor="box-height-slider" className="text-xs font-extrabold">
                            Box Height
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              aria-label="Box height in pixels"
                              data-testid="box-height-input"
                              min={MIN_BOX_HEIGHT}
                              max={maxBoxHeight}
                              value={boxGeometry.boxHeight}
                              onChange={(e) => handleBoxHeightChange(Number(e.target.value))}
                              className="comic-input w-16 px-1.5 py-0.5 text-center text-xs"
                            />
                            <span className="text-[11px] font-bold">px</span>
                          </div>
                        </div>
                        <input
                          id="box-height-slider"
                          data-testid="box-height-slider"
                          type="range"
                          min={MIN_BOX_HEIGHT}
                          max={maxBoxHeight}
                          value={boxGeometry.boxHeight}
                          onChange={(e) => handleBoxHeightChange(Number(e.target.value))}
                          className="pig-slider"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Speech Bubble Tail & Look */}
                  {boxStyle.mode === 'speech' && (
                    <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3.5">
                      <div>
                        <span className="mb-1.5 block text-xs font-extrabold">
                          Speech Bubble Tail Side
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {TAIL_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                setBoxStyle((prev) => ({ ...prev, tailDirection: opt.value }))
                              }
                              className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                                boxStyle.tailDirection === opt.value
                                  ? 'bg-[#FFD23F] text-[#3B1F16]'
                                  : 'bg-white text-[#3B1F16] hover:bg-[#FFF0F6]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="speech-radius-slider" className="block text-xs font-extrabold">
                            Corner Roundness: {boxStyle.cornerRadius}px
                          </label>
                          <input
                            id="speech-radius-slider"
                            type="range"
                            min={0}
                            max={80}
                            value={boxStyle.cornerRadius}
                            onChange={(e) =>
                              setBoxStyle((prev) => ({
                                ...prev,
                                cornerRadius: Number(e.target.value),
                              }))
                            }
                            className="pig-slider"
                          />
                        </div>
                        <div>
                          <label htmlFor="speech-border-slider" className="block text-xs font-extrabold">
                            Border Thickness: {boxStyle.borderWidth}px
                          </label>
                          <input
                            id="speech-border-slider"
                            type="range"
                            min={0}
                            max={16}
                            value={boxStyle.borderWidth}
                            onChange={(e) =>
                              setBoxStyle((prev) => ({
                                ...prev,
                                borderWidth: Number(e.target.value),
                              }))
                            }
                            className="pig-slider"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                        <label className="flex items-center gap-1">
                          Bubble Color
                          <input
                            type="color"
                            value={boxStyle.fillColor}
                            onChange={(e) =>
                              setBoxStyle((prev) => ({ ...prev, fillColor: e.target.value }))
                            }
                            className="h-7 w-9 rounded border-2 border-[#3B1F16]"
                          />
                        </label>
                        <label className="flex items-center gap-1">
                          Border Color
                          <input
                            type="color"
                            value={boxStyle.borderColor}
                            onChange={(e) =>
                              setBoxStyle((prev) => ({ ...prev, borderColor: e.target.value }))
                            }
                            className="h-7 w-9 rounded border-2 border-[#3B1F16]"
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {/* Custom Dialog Box: Styled Presets OR Upload Custom Box Image */}
                  {boxStyle.mode === 'custom' && (
                    <div className="space-y-3.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3.5">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          data-testid="custom-submode-styled"
                          onClick={() =>
                            setBoxStyle((prev) => ({ ...prev, useCustomImage: false }))
                          }
                          className={`comic-btn px-2 py-1.5 text-xs ${
                            !boxStyle.useCustomImage ? 'comic-btn-yellow' : 'comic-btn-white'
                          }`}
                        >
                          <Sparkles className="h-3.5 w-3.5" /> Style a Dialog Box
                        </button>
                        <button
                          type="button"
                          data-testid="custom-submode-image"
                          onClick={() =>
                            setBoxStyle((prev) => ({ ...prev, useCustomImage: true }))
                          }
                          className={`comic-btn px-2 py-1.5 text-xs ${
                            boxStyle.useCustomImage ? 'comic-btn-sky' : 'comic-btn-white'
                          }`}
                        >
                          <ImageIcon className="h-3.5 w-3.5" /> Upload Box Image
                        </button>
                      </div>

                      {!boxStyle.useCustomImage ? (
                        <div className="space-y-3">
                          {/* Preset Picker */}
                          <div>
                            <span className="mb-1.5 block text-xs font-extrabold">
                              Pick a Dialog Box Shape
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {DIALOG_PRESETS.map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  data-testid={`preset-${preset.id}`}
                                  onClick={() =>
                                    setBoxStyle((prev) => applyDialogPreset(prev, preset.id))
                                  }
                                  title={preset.description}
                                  className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                                    boxStyle.preset === preset.id
                                      ? 'bg-[#FF5470] text-white'
                                      : 'bg-white text-[#3B1F16] hover:bg-[#FFF8D6]'
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* RPG Speaker Name Tag */}
                          {boxStyle.preset === 'rpg-dialog' && (
                            <div className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-white p-2.5">
                              <label className="flex items-center gap-2 text-xs font-extrabold">
                                <input
                                  type="checkbox"
                                  checked={boxStyle.showSpeakerTag}
                                  onChange={(e) =>
                                    setBoxStyle((prev) => ({
                                      ...prev,
                                      showSpeakerTag: e.target.checked,
                                    }))
                                  }
                                  className="h-4 w-4 accent-[#FF5470]"
                                />
                                Show Speaker Name Tag
                              </label>
                              {boxStyle.showSpeakerTag && (
                                <input
                                  type="text"
                                  data-testid="speaker-name-input"
                                  value={boxStyle.speakerName}
                                  onChange={(e) =>
                                    setBoxStyle((prev) => ({
                                      ...prev,
                                      speakerName: e.target.value,
                                    }))
                                  }
                                  placeholder="Who's talking? (e.g. Sir Oinks)"
                                  className="comic-input w-full text-xs"
                                />
                              )}
                            </div>
                          )}

                          {/* Colors & Opacity */}
                          <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                            <label className="flex items-center gap-1">
                              Box Fill
                              <input
                                type="color"
                                data-testid="box-fill-color"
                                value={boxStyle.fillColor}
                                onChange={(e) =>
                                  setBoxStyle((prev) => ({ ...prev, fillColor: e.target.value }))
                                }
                                className="h-7 w-9 rounded border-2 border-[#3B1F16]"
                              />
                            </label>
                            <label className="flex items-center gap-1">
                              Border
                              <input
                                type="color"
                                data-testid="box-border-color"
                                value={boxStyle.borderColor}
                                onChange={(e) =>
                                  setBoxStyle((prev) => ({ ...prev, borderColor: e.target.value }))
                                }
                                className="h-7 w-9 rounded border-2 border-[#3B1F16]"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label htmlFor="box-opacity-slider" className="block text-xs font-extrabold">
                                Box Opacity: {Math.round(boxStyle.fillOpacity * 100)}%
                              </label>
                              <input
                                id="box-opacity-slider"
                                data-testid="box-opacity-slider"
                                type="range"
                                min={10}
                                max={100}
                                value={Math.round(boxStyle.fillOpacity * 100)}
                                onChange={(e) =>
                                  setBoxStyle((prev) => ({
                                    ...prev,
                                    fillOpacity: Number(e.target.value) / 100,
                                  }))
                                }
                                className="pig-slider"
                              />
                            </div>
                            <div>
                              <label htmlFor="box-border-slider" className="block text-xs font-extrabold">
                                Border Thickness: {boxStyle.borderWidth}px
                              </label>
                              <input
                                id="box-border-slider"
                                data-testid="box-border-slider"
                                type="range"
                                min={0}
                                max={16}
                                value={boxStyle.borderWidth}
                                onChange={(e) =>
                                  setBoxStyle((prev) => ({
                                    ...prev,
                                    borderWidth: Number(e.target.value),
                                  }))
                                }
                                className="pig-slider"
                              />
                            </div>
                            <div className="col-span-2">
                              <label htmlFor="box-roundness-slider" className="block text-xs font-extrabold">
                                Corner Roundness: {boxStyle.cornerRadius}px
                              </label>
                              <input
                                id="box-roundness-slider"
                                data-testid="box-roundness-slider"
                                type="range"
                                min={0}
                                max={80}
                                value={boxStyle.cornerRadius}
                                onChange={(e) =>
                                  setBoxStyle((prev) => ({
                                    ...prev,
                                    cornerRadius: Number(e.target.value),
                                  }))
                                }
                                className="pig-slider"
                              />
                            </div>
                          </div>

                          {/* Tail / Pointer Picker */}
                          {boxStyle.preset !== 'shout-burst' && (
                            <div>
                              <span className="mb-1.5 block text-xs font-extrabold">
                                {boxStyle.preset === 'thought-cloud'
                                  ? 'Thought Bubbles Side'
                                  : 'Pointer / Tail Side'}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {TAIL_OPTIONS.map((opt) => (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() =>
                                      setBoxStyle((prev) => ({
                                        ...prev,
                                        tailDirection: opt.value,
                                      }))
                                    }
                                    className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                                      boxStyle.tailDirection === opt.value
                                        ? 'bg-[#FFD23F] text-[#3B1F16]'
                                        : 'bg-white text-[#3B1F16] hover:bg-[#FFF8D6]'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        /* Upload Custom Dialog Box Image */
                        <div className="space-y-3 rounded-xl border-2 border-[#3B1F16] bg-white p-3">
                          <p className="text-xs font-bold text-[#5C3629]">
                            Upload your own transparent PNG, SVG, or WebP dialog box frame! Resize it freely behind your words.
                          </p>

                          <div className="flex flex-wrap gap-2">
                            <label className="comic-btn comic-btn-primary flex-1 cursor-pointer py-2 text-xs">
                              <Upload className="h-3.5 w-3.5" />
                              {customBoxImage ? 'Swap Box Image' : 'Upload Box Image'}
                              <input
                                type="file"
                                data-testid="custom-box-image-input"
                                accept="image/png,image/svg+xml,image/webp,image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleCustomBoxImageUpload(f);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                            {customBoxImage && (
                              <button
                                type="button"
                                data-testid="remove-custom-box-image-btn"
                                onClick={handleRemoveCustomBoxImage}
                                className="comic-btn comic-btn-white px-3 py-2 text-xs"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Remove
                              </button>
                            )}
                          </div>

                          {customBoxImageName && (
                            <p
                              data-testid="custom-box-image-name"
                              className="rounded-lg border-2 border-[#3B1F16] bg-[#FFF8D6] px-2.5 py-1 text-[11px] font-extrabold text-[#3B1F16]"
                            >
                              Loaded frame: {customBoxImageName}
                            </p>
                          )}

                          {customBoxImageError && (
                            <p className="rounded-lg border-2 border-[#3B1F16] bg-[#FEE2E2] px-2.5 py-1 text-[11px] font-bold text-[#991B1B]">
                              {customBoxImageError}
                            </p>
                          )}

                          <div className="grid grid-cols-2 gap-2">
                            {(
                              [
                                ['stretch', 'Stretch to Box'],
                                ['contain', 'Keep Frame Shape'],
                              ] as [CustomImageFit, string][]
                            ).map(([fitVal, label]) => (
                              <button
                                key={fitVal}
                                type="button"
                                onClick={() =>
                                  setBoxStyle((prev) => ({ ...prev, customImageFit: fitVal }))
                                }
                                className={`rounded-xl border-2 border-[#3B1F16] px-2 py-1 text-[11px] font-extrabold ${
                                  boxStyle.customImageFit === fitVal
                                    ? 'bg-[#FFD23F] text-[#3B1F16]'
                                    : 'bg-[#FFF9F2] text-[#3B1F16]'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>

                          <div>
                            <label htmlFor="custom-img-opacity-slider" className="block text-xs font-extrabold">
                              Frame Opacity: {Math.round(boxStyle.fillOpacity * 100)}%
                            </label>
                            <input
                              id="custom-img-opacity-slider"
                              type="range"
                              min={10}
                              max={100}
                              value={Math.round(boxStyle.fillOpacity * 100)}
                              onChange={(e) =>
                                setBoxStyle((prev) => ({
                                  ...prev,
                                  fillOpacity: Number(e.target.value) / 100,
                                }))
                              }
                              className="pig-slider"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Move Text Inside Box Controls */}
              <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#EEF9FF] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
                    <Move className="h-3.5 w-3.5 text-[#FF5470]" />
                    {boxStyle.mode === 'none' ? 'Move Your Words' : 'Move Text Inside Box'}
                  </span>
                  <button
                    type="button"
                    data-testid="center-text-btn"
                    onClick={handleCenterText}
                    className="comic-btn comic-btn-white px-2.5 py-1 text-[11px]"
                  >
                    <AlignCenter className="h-3 w-3" /> Center Text
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="text-offset-x-slider" className="block text-xs font-extrabold">
                      Move Text Left / Right: {boxGeometry.textOffsetX > 0 ? `+${boxGeometry.textOffsetX}` : boxGeometry.textOffsetX}px
                    </label>
                    <input
                      id="text-offset-x-slider"
                      data-testid="text-offset-x-slider"
                      type="range"
                      min={textOffsetBounds.minX}
                      max={textOffsetBounds.maxX}
                      value={boxGeometry.textOffsetX}
                      disabled={textOffsetBounds.minX === textOffsetBounds.maxX}
                      onChange={(e) =>
                        handleTextOffsetChange(Number(e.target.value), boxGeometry.textOffsetY)
                      }
                      className="pig-slider"
                    />
                  </div>
                  <div>
                    <label htmlFor="text-offset-y-slider" className="block text-xs font-extrabold">
                      Move Text Up / Down: {boxGeometry.textOffsetY > 0 ? `+${boxGeometry.textOffsetY}` : boxGeometry.textOffsetY}px
                    </label>
                    <input
                      id="text-offset-y-slider"
                      data-testid="text-offset-y-slider"
                      type="range"
                      min={textOffsetBounds.minY}
                      max={textOffsetBounds.maxY}
                      value={boxGeometry.textOffsetY}
                      disabled={textOffsetBounds.minY === textOffsetBounds.maxY}
                      onChange={(e) =>
                        handleTextOffsetChange(boxGeometry.textOffsetX, Number(e.target.value))
                      }
                      className="pig-slider"
                    />
                  </div>
                </div>

                {boxStyle.mode !== 'none' && (
                  <div className="space-y-1">
                    <label className="flex items-center gap-2 text-xs font-bold">
                      <input
                        type="checkbox"
                        data-testid="keep-text-inside-checkbox"
                        checked={keepTextInsideBox}
                        onChange={(e) => handleKeepInsideToggle(e.target.checked)}
                        className="h-4 w-4 accent-[#FF5470]"
                      />
                      Keep Text Inside Box
                    </label>
                    {keepTextInsideBox &&
                      (textOffsetBounds.maxX === 0 || textOffsetBounds.maxY === 0) && (
                        <p className="text-[11px] font-bold text-[#6B4436]">
                          Make the box a little bigger (or untick Keep Text Inside Box) for more wiggle room!
                        </p>
                      )}
                  </div>
                )}
              </div>
            </div>

            {/* Section 3: Background Photo & Export */}
            <div className="comic-card space-y-3 bg-white p-5">
              <div className="flex flex-wrap gap-2">
                <label className="comic-btn comic-btn-white flex-1 cursor-pointer py-2 text-xs">
                  <Upload className="h-3.5 w-3.5" /> Add Background Photo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        const img = await loadImageFromBlob(f);
                        const c = document.createElement('canvas');
                        c.width = img.naturalWidth;
                        c.height = img.naturalHeight;
                        c.getContext('2d')!.drawImage(img, 0, 0);
                        setBgCanvas(c);
                      }
                    }}
                  />
                </label>
                {bgCanvas && (
                  <button
                    type="button"
                    onClick={() => setBgCanvas(null)}
                    className="comic-btn comic-btn-white px-3 text-xs"
                  >
                    Clear Photo
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Export file format"
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                  className="comic-input text-xs"
                >
                  <option value="png">PNG (Best + See-Through)</option>
                  <option value="webp">WebP (Small &amp; Crisp)</option>
                  <option value="jpeg">JPEG (Classic Photo)</option>
                </select>
                <button
                  type="button"
                  data-testid="export-overlay-btn"
                  onClick={exportOverlayImage}
                  className="comic-btn comic-btn-primary flex-1 py-2.5 text-sm"
                >
                  <Download className="h-4 w-4" /> Download Picture ({exportFormat.toUpperCase()})
                </button>
              </div>
              <p className="text-[11px] font-bold text-[#6B4436]">
                Export saves your clean artwork with zero dotted lines or resize handles!
              </p>
            </div>
          </div>

          {/* Right Live Interactive Canvas Column */}
          <div className="lg:col-span-7">
            <div className="comic-card space-y-3 bg-white p-4 lg:sticky lg:top-24">
              {/* Interactive Canvas Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Canvas drag mode">
                  <span className="mr-1 text-[11px] font-extrabold text-[#6B4436]">Canvas Drag:</span>
                  {(
                    [
                      ['auto', 'Auto'],
                      ['text', 'Move Text'],
                      ['box', 'Move Box'],
                    ] as [DragMode, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      data-testid={`drag-mode-${val}`}
                      disabled={val === 'box' && boxStyle.mode === 'none'}
                      onClick={() => setDragMode(val)}
                      className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-[11px] font-extrabold transition-colors disabled:opacity-45 ${
                        dragMode === val
                          ? 'bg-[#FF5470] text-white'
                          : 'bg-white text-[#3B1F16] hover:bg-[#FFF0F6]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {boxStyle.mode !== 'none' && (
                  <button
                    type="button"
                    data-testid="center-box-btn"
                    onClick={handleCenterBox}
                    className="rounded-xl border-2 border-[#3B1F16] bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#3B1F16] hover:bg-[#FFF8D6]"
                  >
                    <RotateCcw className="mr-1 inline h-3 w-3" /> Center Box
                  </button>
                )}
              </div>

              {/* Interactive Preview Canvas */}
              <div className="checkerboard-bg flex w-full items-center justify-center rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
                <canvas
                  ref={previewRef}
                  data-testid="text-overlay-canvas"
                  data-box-mode={boxStyle.mode}
                  data-box-width={boxGeometry.boxWidth}
                  data-box-height={boxGeometry.boxHeight}
                  data-box-x={boxGeometry.boxX}
                  data-box-y={boxGeometry.boxY}
                  data-text-offset-x={boxGeometry.textOffsetX}
                  data-text-offset-y={boxGeometry.textOffsetY}
                  data-font-size={fontSize}
                  style={{ cursor: canvasCursor }}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={endDragSession}
                  onPointerCancel={endDragSession}
                  onPointerLeave={() => {
                    if (!dragSessionRef.current) setHoveredTarget({ kind: 'none' });
                  }}
                  className="max-h-[520px] max-w-full touch-none select-none rounded-lg"
                />
              </div>

              {/* Friendly Live Readout & Drag Tip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-3 py-2 text-xs font-extrabold text-[#3B1F16]">
                <div className="flex flex-wrap items-center gap-2">
                  {boxStyle.mode !== 'none' && (
                    <span
                      data-testid="box-size-readout"
                      className="rounded-lg border-2 border-[#3B1F16] bg-[#FFD23F] px-2 py-0.5 text-[11px]"
                    >
                      Box: {boxGeometry.boxWidth} × {boxGeometry.boxHeight} px
                    </span>
                  )}
                  <span
                    data-testid="text-offset-readout"
                    className="rounded-lg border-2 border-[#3B1F16] bg-white px-2 py-0.5 text-[11px]"
                  >
                    Text Shift: ({boxGeometry.textOffsetX}, {boxGeometry.textOffsetY})
                  </span>
                </div>
                <p className="text-[11px] font-bold text-[#5C3629]">
                  {boxStyle.mode === 'none'
                    ? 'Tip: Drag your words right on the picture to place them anywhere!'
                    : 'Tip: Drag corner squares to resize the box, grab words to slide text inside, or grab the border to move the whole box!'}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Tab 2: opentype.js Font Extraction & Inspector */
        <div className="comic-card space-y-5 bg-white p-6">
          <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-5 sm:flex-row">
            <div>
              <h2 className="font-display text-xl font-extrabold text-[#3B1F16]">
                Font Explorer &amp; SVG Letter Saver
              </h2>
              <p className="text-xs font-bold text-[#5C3629] sm:text-sm">
                Pick any .ttf, .otf, or .woff font file from your device to peek at every letter, symbol, and detail — and save words as crisp SVG art!
              </p>
            </div>
            <label className="comic-btn comic-btn-primary shrink-0 cursor-pointer text-sm">
              <Upload className="h-4 w-4" /> Pick a Font (.TTF / .OTF / .WOFF)
              <input
                type="file"
                accept=".ttf,.otf,.woff"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleCustomFontUpload(f);
                }}
              />
            </label>
          </div>

          {fontError && (
            <p className="rounded-xl border-2 border-[#3B1F16] bg-[#FEF3C7] p-3 text-xs font-bold text-[#92400E]">
              {fontError}
            </p>
          )}

          {inspection ? (
            <div className="space-y-6">
              {/* Metadata & Metrics Grid */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ['Family', `${inspection.familyName} (${inspection.subfamilyName})`],
                  ['Version', inspection.version],
                  [
                    'Metrics',
                    `UPM: ${inspection.unitsPerEm} • Asc: ${inspection.ascender} • Desc: ${inspection.descender}`,
                  ],
                  [
                    'Glyphs & Tables',
                    `${inspection.numGlyphs} glyphs • ${inspection.tableNames.length} OpenType tables`,
                  ],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
                    <p className="font-display text-[11px] font-extrabold uppercase text-[#FF5470]">
                      {k}
                    </p>
                    <p className="mt-0.5 text-xs font-extrabold text-[#3B1F16]">{v}</p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <span className="text-xs font-extrabold">OpenType Tables:</span>
                {inspection.tableNames.map((t) => (
                  <span
                    key={t}
                    className="rounded-md border border-[#3B1F16] bg-[#FFD23F] px-2 py-0.5 font-mono text-[11px] font-bold"
                  >
                    {t}
                  </span>
                ))}
              </div>

              {/* Text-to-SVG Vector Outlines */}
              <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-4">
                <p className="font-display text-sm font-extrabold">
                  Turn Any Text Into Crisp SVG Vector Shapes
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={inspectorText}
                    onChange={(e) => setInspectorText(e.target.value)}
                    className="comic-input flex-1 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const svg = textToVectorSvg(
                        inspection.font,
                        inspectorText,
                        96,
                        '#3B1F16',
                        '#FF5470',
                        2
                      );
                      downloadBlob(
                        new Blob([svg], { type: 'image/svg+xml' }),
                        `${inspection.familyName}-outlines.svg`
                      );
                    }}
                    className="comic-btn comic-btn-primary text-xs"
                  >
                    <Download className="h-3.5 w-3.5" /> Save Text as SVG
                  </button>
                </div>
                {(() => {
                  const vec = textToVectorData(inspection.font, inspectorText, 76, 1.5);
                  return (
                    <div className="overflow-x-auto rounded-xl border-2 border-[#3B1F16] bg-white p-3">
                      <svg
                        viewBox={vec.viewBox}
                        width={vec.width}
                        height={vec.height}
                        className="max-w-full"
                      >
                        <path
                          d={vec.pathData}
                          fill="#3B1F16"
                          stroke="#FF5470"
                          strokeWidth={1.5}
                          strokeLinejoin="round"
                        />
                      </svg>
                    </div>
                  );
                })()}
              </div>

              {/* Interactive Glyph Map */}
              <div className="grid gap-4 lg:grid-cols-12">
                <div className="lg:col-span-8">
                  <p className="mb-2 font-display text-sm font-extrabold">
                    Character / Glyph Map (Showing {inspection.glyphs.length} of{' '}
                    {inspection.numGlyphs})
                  </p>
                  <div className="grid max-h-[340px] grid-cols-6 gap-2 overflow-y-auto pr-1 sm:grid-cols-8">
                    {inspection.glyphs.map((g) => (
                      <button
                        key={g.index}
                        type="button"
                        onClick={() => setSelectedGlyph(g)}
                        className={`flex flex-col items-center justify-center rounded-xl border-2 border-[#3B1F16] p-2 transition-colors ${
                          selectedGlyph?.index === g.index
                            ? 'bg-[#FFB8D9]'
                            : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
                        }`}
                      >
                        <svg viewBox={g.viewBox} className="h-8 w-8">
                          <path d={g.pathData} fill="#3B1F16" />
                        </svg>
                        <span className="mt-1 truncate text-[10px] font-bold">
                          {g.char || g.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {selectedGlyph && (
                  <div className="comic-card-pink flex flex-col items-center justify-between p-4 text-center lg:col-span-4">
                    <div>
                      <p className="font-display text-sm font-extrabold">
                        Glyph #{selectedGlyph.index}: {selectedGlyph.name}
                      </p>
                      <p className="text-xs font-bold text-[#6B4436]">
                        {selectedGlyph.unicode
                          ? `U+${selectedGlyph.unicode.toString(16).toUpperCase().padStart(4, '0')}`
                          : 'Unencoded'}{' '}
                        • Advance: {selectedGlyph.advanceWidth}
                      </p>
                    </div>
                    <svg
                      viewBox={selectedGlyph.viewBox}
                      className="my-3 h-36 w-36 rounded-2xl border-2 border-[#3B1F16] bg-white p-2"
                    >
                      <path d={selectedGlyph.pathData} fill="#3B1F16" />
                    </svg>
                    <div className="flex w-full gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          downloadBlob(
                            new Blob([glyphToSvg(selectedGlyph)], { type: 'image/svg+xml' }),
                            `glyph-${selectedGlyph.name || selectedGlyph.index}.svg`
                          )
                        }
                        className="comic-btn comic-btn-yellow flex-1 py-1.5 text-xs"
                      >
                        SVG
                      </button>
                      <button
                        type="button"
                        onClick={() => exportGlyphPng(selectedGlyph)}
                        className="comic-btn comic-btn-green flex-1 py-1.5 text-xs"
                      >
                        PNG
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-center text-sm font-bold text-[#6B4436]">
              Pick any .ttf, .otf, or .woff font file above to see all its characters and save crisp SVG letters!
            </p>
          )}
        </div>
      )}
    </div>
  );
};
