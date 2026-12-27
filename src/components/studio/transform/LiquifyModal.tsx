import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Eye,
  Hand,
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
  Shield,
  ShieldOff,
  Sparkles,
  Undo2,
  Waves,
  X,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  LIQUIFY_BRUSHES,
  LiquifyField,
  LiquifyRenderer,
  type LiquifyBrushId,
  type LiquifyFieldSnapshot,
} from '@/lib/studio/transform/liquifyEngine';

interface LiquifyModalProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

function renderBrushIcon(id: LiquifyBrushId): React.ReactNode {
  switch (id) {
    case 'push':
      return <Hand className="h-3.5 w-3.5 shrink-0" />;
    case 'twirl-cw':
      return <RotateCw className="h-3.5 w-3.5 shrink-0" />;
    case 'twirl-ccw':
      return <RotateCcw className="h-3.5 w-3.5 shrink-0" />;
    case 'pucker':
      return <Minimize2 className="h-3.5 w-3.5 shrink-0" />;
    case 'bloat':
      return <Maximize2 className="h-3.5 w-3.5 shrink-0" />;
    case 'reconstruct':
      return <Undo2 className="h-3.5 w-3.5 shrink-0" />;
    case 'freeze':
      return <Shield className="h-3.5 w-3.5 shrink-0" />;
    case 'thaw':
      return <ShieldOff className="h-3.5 w-3.5 shrink-0" />;
  }
}

export const LiquifyModal: React.FC<LiquifyModalProps> = ({ engine, snap }) => {
  const [brush, setBrush] = useState<LiquifyBrushId>('push');
  const [sizePx, setSizePx] = useState(96);
  const [strength, setStrength] = useState(65); // 5..100
  const [density, setDensity] = useState(55);   // 10..100
  const [showOriginal, setShowOriginal] = useState(false);
  const [showFreezeMask, setShowFreezeMask] = useState(true);
  const [backendLabel, setBackendLabel] = useState<'webgl2' | 'canvas2d'>('webgl2');
  const [nativeDims, setNativeDims] = useState<{ w: number; h: number }>({ w: 900, h: 600 });
  const [undoDepth, setUndoDepth] = useState(0);
  const [committing, setCommitting] = useState(false);
  const [cursorRing, setCursorRing] = useState<{ x: number; y: number; r: number } | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<LiquifyField | null>(null);
  const rendererRef = useRef<LiquifyRenderer | null>(null);
  const undoStackRef = useRef<LiquifyFieldSnapshot[]>([]);
  const draggingRef = useRef<{ lastU: number; lastV: number } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const settingsRef = useRef({ brush, sizePx, strength, density, showOriginal, showFreezeMask });
  settingsRef.current = { brush, sizePx, strength, density, showOriginal, showFreezeMask };

  const schedulePreviewRender = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const canvas = previewCanvasRef.current;
      const renderer = rendererRef.current;
      if (!canvas || !renderer) return;
      renderer.renderPreviewToCanvas(canvas, {
        showOriginal: settingsRef.current.showOriginal,
        showFreezeMask: settingsRef.current.showFreezeMask,
      });
    });
  }, []);

  // Initialize WebGL2 / Canvas2D Liquify engine when modal opens
  useEffect(() => {
    if (!snap.liquifyModalOpen) return;
    const srcCanvas = engine.getLiquifySourceCanvas();
    if (!srcCanvas) return;

    const field = new LiquifyField(srcCanvas.width, srcCanvas.height, 320);
    const renderer = new LiquifyRenderer(srcCanvas, field);
    fieldRef.current = field;
    rendererRef.current = renderer;
    undoStackRef.current = [];
    setUndoDepth(0);
    setBackendLabel(renderer.backend);
    setNativeDims({ w: srcCanvas.width, h: srcCanvas.height });
    setShowOriginal(false);

    // Size preview canvas cleanly to fit proxy resolution (<= 960px longest side)
    const preview = previewCanvasRef.current;
    if (preview) {
      const proxyScale = Math.min(1, 900 / Math.max(srcCanvas.width, srcCanvas.height));
      preview.width = Math.max(1, Math.round(srcCanvas.width * proxyScale));
      preview.height = Math.max(1, Math.round(srcCanvas.height * proxyScale));
      renderer.renderPreviewToCanvas(preview, { showOriginal: false, showFreezeMask: true });
    }

    return () => {
      if (holdTimerRef.current !== null) {
        window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      renderer.dispose();
      rendererRef.current = null;
      fieldRef.current = null;
      undoStackRef.current = [];
    };
  }, [engine, snap.liquifyModalOpen]);

  // Re-render whenever Before/After or Freeze overlay toggles
  useEffect(() => {
    if (!snap.liquifyModalOpen) return;
    schedulePreviewRender();
  }, [snap.liquifyModalOpen, showOriginal, showFreezeMask, schedulePreviewRender]);

  // Bracket shortcuts [ / ] for brush size while Liquify modal is open
  useEffect(() => {
    if (!snap.liquifyModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '[') {
        e.preventDefault();
        setSizePx((s) => Math.max(12, s - 12));
      } else if (e.key === ']') {
        e.preventDefault();
        setSizePx((s) => Math.min(280, s + 12));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [snap.liquifyModalOpen]);

  if (!snap.liquifyModalOpen) return null;

  const activeLayer = engine.getActiveLayer();

  const getUvAndRing = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const u = Math.max(0, Math.min(1, lx / Math.max(1, rect.width)));
    const v = Math.max(0, Math.min(1, ly / Math.max(1, rect.height)));
    const screenRadius = Math.max(
      4,
      (settingsRef.current.sizePx * 0.5 * rect.width) / Math.max(1, nativeDims.w)
    );
    return { u, v, lx, ly, screenRadius };
  };

  const pushLocalUndo = () => {
    const field = fieldRef.current;
    if (!field) return;
    const stack = undoStackRef.current;
    stack.push(field.cloneState());
    if (stack.length > 20) stack.shift();
    setUndoDepth(stack.length);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const field = fieldRef.current;
    if (!field) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (showOriginal) setShowOriginal(false);

    pushLocalUndo();
    const { u, v, lx, ly, screenRadius } = getUvAndRing(e);
    setCursorRing({ x: lx, y: ly, r: screenRadius });
    draggingRef.current = { lastU: u, lastV: v };

    const s = settingsRef.current;
    const brushSettings = {
      brush: s.brush,
      sizePx: s.sizePx,
      strength: s.strength / 100,
      density: s.density / 100,
    };

    if (s.brush !== 'push') {
      field.applyDab(u, v, 0, 0, brushSettings);
      schedulePreviewRender();

      // Continuous press-and-hold effect for Twirl, Pucker, Bloat, Reconstruct
      if (s.brush === 'twirl-cw' || s.brush === 'twirl-ccw' || s.brush === 'pucker' || s.brush === 'bloat') {
        if (holdTimerRef.current !== null) window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = window.setInterval(() => {
          const cur = draggingRef.current;
          const curField = fieldRef.current;
          if (!cur || !curField) return;
          const cs = settingsRef.current;
          curField.applyDab(cur.lastU, cur.lastV, 0, 0, {
            brush: cs.brush,
            sizePx: cs.sizePx,
            strength: cs.strength / 100,
            density: cs.density / 100,
          });
          schedulePreviewRender();
        }, 32);
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { u, v, lx, ly, screenRadius } = getUvAndRing(e);
    setCursorRing({ x: lx, y: ly, r: screenRadius });

    const drag = draggingRef.current;
    const field = fieldRef.current;
    if (!drag || !field) return;

    const s = settingsRef.current;
    field.applyStrokeSegment(drag.lastU, drag.lastV, u, v, {
      brush: s.brush,
      sizePx: s.sizePx,
      strength: s.strength / 100,
      density: s.density / 100,
    });
    drag.lastU = u;
    drag.lastV = v;
    schedulePreviewRender();
  };

  const onPointerUp = () => {
    draggingRef.current = null;
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handleLocalUndo = () => {
    const field = fieldRef.current;
    const prev = undoStackRef.current.pop();
    if (!field || !prev) return;
    field.restoreState(prev);
    setUndoDepth(undoStackRef.current.length);
    schedulePreviewRender();
  };

  const handleResetMesh = () => {
    const field = fieldRef.current;
    if (!field) return;
    pushLocalUndo();
    field.resetDisplacement();
    schedulePreviewRender();
  };

  const handleClearFreeze = () => {
    const field = fieldRef.current;
    if (!field) return;
    pushLocalUndo();
    field.clearFreezeMask();
    schedulePreviewRender();
  };

  const handleInvertFreeze = () => {
    const field = fieldRef.current;
    if (!field) return;
    pushLocalUndo();
    field.invertFreezeMask();
    schedulePreviewRender();
  };

  const handleCommit = () => {
    const renderer = rendererRef.current;
    if (!renderer || committing) return;
    setCommitting(true);
    try {
      const fullResCanvas = renderer.renderFullResolutionCanvas();
      engine.commitLiquifyCanvas(fullResCanvas);
    } finally {
      setCommitting(false);
    }
  };

  const activeBrushMeta = LIQUIFY_BRUSHES.find((b) => b.id === brush) ?? LIQUIFY_BRUSHES[0];

  return (
    <div
      data-liquify-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B1F16]/65 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Liquify Studio"
    >
      <div className="comic-card flex max-h-[94vh] w-full max-w-5xl min-w-0 flex-col overflow-hidden bg-[#FFF9F2]">
        {/* Modal Header */}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b-2 border-[#3B1F16] bg-white px-3 py-2.5 sm:px-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border-2 border-[#3B1F16] bg-[#FFD23F]">
              <Waves className="h-4 w-4 text-[#3B1F16]" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display truncate text-base font-extrabold text-[#3B1F16]">
                Liquify Studio
              </h2>
              <p className="truncate text-[11px] font-bold text-[#5C3629]">
                Sculpt &ldquo;{activeLayer?.name ?? 'Layer'}&rdquo; live ({nativeDims.w}×{nativeDims.h}px full-res commit)
              </p>
            </div>
            <span
              data-liquify-backend
              className="rounded-lg border border-[#3B1F16]/30 bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-extrabold text-[#14532D]"
            >
              {backendLabel === 'webgl2' ? 'WebGL2 60fps GPU' : 'Canvas2D'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-liquify-before-after
              onClick={() => setShowOriginal((v) => !v)}
              className={`comic-btn px-2.5 py-1 text-xs ${
                showOriginal ? 'comic-btn-yellow' : 'comic-btn-white'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{showOriginal ? 'Showing Original' : 'Before / After'}</span>
            </button>
            <button
              type="button"
              onClick={() => engine.setLiquifyModalOpen(false)}
              className="comic-btn comic-btn-white px-2 py-1 text-xs"
              aria-label="Close Liquify Studio"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Responsive Workspace Grid */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-12">
          {/* Interactive Liquify Viewport */}
          <div className="flex min-w-0 flex-col gap-2 lg:col-span-8">
            <div className="relative flex min-h-[260px] flex-1 items-center justify-center overflow-hidden rounded-2xl border-2 border-[#3B1F16] bg-[#EAE1DA] p-2 sm:min-h-[380px]">
              <div className="relative inline-block max-h-[58vh] max-w-full">
                <canvas
                  ref={previewCanvasRef}
                  data-liquify-canvas
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                  onPointerLeave={() => {
                    setCursorRing(null);
                    onPointerUp();
                  }}
                  className="block max-h-[56vh] max-w-full cursor-none touch-none rounded-lg border border-[#3B1F16]/40 bg-white shadow-sm"
                  style={{
                    backgroundImage:
                      'linear-gradient(45deg, #e7dcd5 25%, transparent 25%), linear-gradient(-45deg, #e7dcd5 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e7dcd5 75%), linear-gradient(-45deg, transparent 75%, #e7dcd5 75%)',
                    backgroundSize: '16px 16px',
                    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                  }}
                />
                {cursorRing && (
                  <div
                    className="pointer-events-none absolute rounded-full border-2 border-[#3B1F16] shadow-[0_0_0_1.5px_#FFFFFF]"
                    style={{
                      left: cursorRing.x - cursorRing.r,
                      top: cursorRing.y - cursorRing.r,
                      width: cursorRing.r * 2,
                      height: cursorRing.r * 2,
                    }}
                  />
                )}
              </div>
              {showOriginal && (
                <div className="pointer-events-none absolute top-3 left-3 rounded-lg border-2 border-[#3B1F16] bg-[#FFD23F] px-2.5 py-0.5 text-[11px] font-extrabold text-[#3B1F16]">
                  ORIGINAL (BEFORE)
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#3B1F16]/25 bg-white px-3 py-1.5 text-[11px] font-bold text-[#5C3629]">
              <span className="truncate">
                <Sparkles className="mr-1 inline h-3.5 w-3.5 text-[#FF5470]" />
                {activeBrushMeta.label}: {activeBrushMeta.hint}
              </span>
              <span className="hidden text-[10px] text-[#5C3629]/80 sm:inline">
                Tip: Press [ or ] to resize brush
              </span>
            </div>
          </div>

          {/* Right Controls Column */}
          <div className="flex min-w-0 flex-col gap-3 rounded-2xl border-2 border-[#3B1F16] bg-white p-3 lg:col-span-4">
            <div>
              <p className="font-display mb-1.5 text-xs font-extrabold uppercase text-[#FF5470]">
                Liquify Brushes
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {LIQUIFY_BRUSHES.filter((b) => !b.isMask).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    data-liquify-brush={b.id}
                    title={`${b.hint} (${b.proLabel})`}
                    onClick={() => setBrush(b.id)}
                    className={`flex min-w-0 items-center gap-1.5 rounded-xl border-2 border-[#3B1F16] px-2 py-1.5 text-left text-[11px] font-extrabold transition-colors ${
                      brush === b.id
                        ? 'bg-[#FFD23F] text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]'
                        : 'bg-[#FFF9F2] text-[#3B1F16] hover:bg-[#FFF0F6]'
                    }`}
                  >
                    {renderBrushIcon(b.id)}
                    <span className="truncate">{b.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Freeze / Thaw Protection Shield Section */}
            <div className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-2">
              <div className="mb-1.5 flex items-center justify-between gap-1">
                <p className="font-display text-[11px] font-extrabold text-[#3B1F16]">
                  Freeze Protection Shield
                </p>
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  <input
                    type="checkbox"
                    checked={showFreezeMask}
                    onChange={(e) => setShowFreezeMask(e.target.checked)}
                    className="accent-[#FF5470]"
                  />
                  Show Pink
                </label>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {LIQUIFY_BRUSHES.filter((b) => b.isMask).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    data-liquify-brush={b.id}
                    onClick={() => setBrush(b.id)}
                    className={`flex min-w-0 items-center gap-1 rounded-lg border-2 border-[#3B1F16] px-2 py-1 text-[11px] font-extrabold ${
                      brush === b.id ? 'bg-[#FF5470] text-white' : 'bg-white text-[#3B1F16]'
                    }`}
                  >
                    {renderBrushIcon(b.id)}
                    <span className="truncate">{b.label}</span>
                  </button>
                ))}
              </div>
              <div className="mt-1.5 flex gap-1.5">
                <button
                  type="button"
                  onClick={handleInvertFreeze}
                  className="flex-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                >
                  Invert Shield
                </button>
                <button
                  type="button"
                  onClick={handleClearFreeze}
                  className="flex-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                >
                  Clear Shield
                </button>
              </div>
            </div>

            {/* Brush Size, Pressure/Strength & Density Sliders */}
            <div className="space-y-2.5 text-xs">
              <div>
                <div className="flex justify-between font-extrabold text-[#3B1F16]">
                  <span>Brush Size</span>
                  <span>{sizePx} px</span>
                </div>
                <input
                  type="range"
                  data-liquify-size
                  min={12}
                  max={280}
                  value={sizePx}
                  onChange={(e) => setSizePx(Number(e.target.value))}
                  className="pig-slider mt-1 w-full"
                />
              </div>

              <div>
                <div className="flex justify-between font-extrabold text-[#3B1F16]">
                  <span>Pressure / Strength</span>
                  <span>{strength}%</span>
                </div>
                <input
                  type="range"
                  data-liquify-strength
                  min={5}
                  max={100}
                  value={strength}
                  onChange={(e) => setStrength(Number(e.target.value))}
                  className="pig-slider mt-1 w-full"
                />
              </div>

              <div>
                <div className="flex justify-between font-extrabold text-[#3B1F16]">
                  <span>Brush Density (Falloff)</span>
                  <span>{density}%</span>
                </div>
                <input
                  type="range"
                  data-liquify-density
                  min={10}
                  max={100}
                  value={density}
                  onChange={(e) => setDensity(Number(e.target.value))}
                  className="pig-slider mt-1 w-full"
                />
              </div>
            </div>

            {/* Local Undo & Reset Mesh */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-liquify-undo
                disabled={undoDepth === 0}
                onClick={handleLocalUndo}
                className="comic-btn comic-btn-white py-1.5 text-[11px] disabled:opacity-45"
              >
                <Undo2 className="h-3.5 w-3.5" /> Undo Stroke
              </button>
              <button
                type="button"
                data-liquify-reset
                onClick={handleResetMesh}
                className="comic-btn comic-btn-white py-1.5 text-[11px]"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Mesh
              </button>
            </div>

            {/* Commit / Cancel Footer */}
            <div className="mt-auto flex gap-2 border-t-2 border-[#3B1F16]/15 pt-2.5">
              <button
                type="button"
                onClick={() => engine.setLiquifyModalOpen(false)}
                className="comic-btn comic-btn-white flex-1 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                data-liquify-apply
                disabled={committing}
                onClick={handleCommit}
                className="comic-btn comic-btn-green flex-1 py-2 text-xs disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                <span>{committing ? 'Applying...' : 'Apply Liquify'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
