import React, { useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Link2,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildCurveLUT,
  type CurvePoint,
  type HistogramData,
  type HslBandKey,
} from '@/lib/engines/colorRaw';
import { parseCubeLUT } from '@/lib/engines/lut3d';
import {
  CURVE_PRESETS,
  getHslBandsFromParams,
  GRADIENT_MAP_PRESETS,
  HSL_BAND_ORDER,
  PHASE3_ADJUSTMENT_META,
  PHOTO_FILTER_PRESETS,
  registerPhase3Adjustments,
  STUDIO_BUILTIN_LUTS,
} from '@/lib/studio/compositor/adjustmentShaders';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  BLEND_MODE_META,
  flattenLayerIdsBottomToTop,
  type AdjustmentConfig,
  type BlendMode27,
  type GradientStop,
  type Phase3AdjustmentType,
  type StudioLayerNode,
} from '@/lib/studio/types';

registerPhase3Adjustments();

interface AdjustmentInspectorProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

type CurveChannelKey = 'rgb' | 'r' | 'g' | 'b';
type LevelsChannelKey = 'rgb' | 'r' | 'g' | 'b';

function asNum(params: Record<string, unknown>, key: string, fallback: number): number {
  const v = params[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function asBool(params: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const v = params[key];
  return typeof v === 'boolean' ? v : fallback;
}

function asStr(params: Record<string, unknown>, key: string, fallback: string): string {
  const v = params[key];
  return typeof v === 'string' ? v : fallback;
}

function asCurvePoints(params: Record<string, unknown>, key: CurveChannelKey): CurvePoint[] {
  const raw = params[key];
  if (Array.isArray(raw) && raw.length >= 2) {
    return raw as CurvePoint[];
  }
  return [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ];
}

function asStops(params: Record<string, unknown>): GradientStop[] {
  const raw = params.stops;
  if (Array.isArray(raw) && raw.length >= 2) {
    return raw as GradientStop[];
  }
  return GRADIENT_MAP_PRESETS[0].stops;
}

// ============================================================================
// Live RGB Histogram Component (powered by colorRaw.ts computeHistogram)
// ============================================================================

const LiveRgbHistogram: React.FC<{
  histogram: HistogramData;
  height?: number;
  markers?: { inBlack: number; gamma: number; inWhite: number };
}> = ({ histogram, height = 66, markers }) => {
  const buildPath = (bins: Uint32Array) => {
    const maxVal = Math.max(1, histogram.maxCount);
    const pts: string[] = [`M 0 ${height}`];
    for (let i = 0; i < 256; i += 2) {
      const avg = (bins[i] + (bins[i + 1] ?? bins[i])) * 0.5;
      const hNorm = Math.min(1, Math.pow(avg / maxVal, 0.72));
      const y = (height - hNorm * (height - 4)).toFixed(1);
      pts.push(`L ${i} ${y}`);
    }
    pts.push(`L 255 ${height} Z`);
    return pts.join(' ');
  };

  const gammaX = markers
    ? Math.round(
        markers.inBlack +
          (markers.inWhite - markers.inBlack) * Math.pow(0.5, markers.gamma)
      )
    : null;

  return (
    <div
      data-live-histogram
      className="relative overflow-hidden rounded-xl border-2 border-[#3B1F16] bg-[#FFFDF8] p-1"
    >
      <svg
        viewBox={`0 0 255 ${height}`}
        preserveAspectRatio="none"
        className="block w-full"
        style={{ height }}
        aria-label="Live RGB Histogram"
      >
        {/* Subtle vertical quarter guides */}
        {[64, 128, 192].map((gx) => (
          <line
            key={gx}
            x1={gx}
            y1={0}
            x2={gx}
            y2={height}
            stroke="#3B1F16"
            strokeOpacity={0.12}
            strokeDasharray="2 2"
          />
        ))}
        <path d={buildPath(histogram.luma)} fill="#3B1F16" fillOpacity={0.14} />
        <path d={buildPath(histogram.r)} fill="#EF4444" fillOpacity={0.34} />
        <path d={buildPath(histogram.g)} fill="#22C55E" fillOpacity={0.32} />
        <path d={buildPath(histogram.b)} fill="#3B82F6" fillOpacity={0.34} />
        {markers && (
          <>
            <line
              x1={markers.inBlack}
              y1={0}
              x2={markers.inBlack}
              y2={height}
              stroke="#111827"
              strokeWidth={1.6}
            />
            {gammaX !== null && (
              <line
                x1={gammaX}
                y1={0}
                x2={gammaX}
                y2={height}
                stroke="#F59E0B"
                strokeWidth={1.6}
                strokeDasharray="3 2"
              />
            )}
            <line
              x1={markers.inWhite}
              y1={0}
              x2={markers.inWhite}
              y2={height}
              stroke="#FF5470"
              strokeWidth={1.6}
            />
          </>
        )}
      </svg>
      <div className="mt-0.5 flex items-center justify-between px-1 text-[9px] font-extrabold text-[#6B4436]">
        <span>Shadows (0)</span>
        <span>Live RGB Histogram</span>
        <span>Highlights (255)</span>
      </div>
    </div>
  );
};

// ============================================================================
// Interactive Cubic Spline Curves Editor (RGB / R / G / B)
// ============================================================================

const CURVE_W = 360;
const CURVE_H = 112;
const toSvgX = (x: number) => (x / 255) * CURVE_W;
const toSvgY = (y: number) => (1 - y / 255) * CURVE_H;

const InteractiveCurvesEditor: React.FC<{
  params: Record<string, unknown>;
  histogram: HistogramData;
  onChange: (nextParams: Record<string, unknown>, recordHistory: boolean) => void;
}> = ({ params, histogram, onChange }) => {
  const [channel, setChannel] = useState<CurveChannelKey>('rgb');
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const points = asCurvePoints(params, channel);
  const lut = useMemo(() => buildCurveLUT(points), [points]);

  const channelColor: Record<CurveChannelKey, string> = {
    rgb: '#3B1F16',
    r: '#EF4444',
    g: '#16A34A',
    b: '#2563EB',
  };

  const buildHistPath = (bins: Uint32Array) => {
    const maxVal = Math.max(1, histogram.maxCount);
    const cmds = [`M 0 ${CURVE_H}`];
    for (let i = 0; i < 256; i += 2) {
      const h = Math.min(1, Math.pow(bins[i] / maxVal, 0.7)) * (CURVE_H - 8);
      cmds.push(`L ${toSvgX(i).toFixed(1)} ${(CURVE_H - h).toFixed(1)}`);
    }
    cmds.push(`L ${CURVE_W} ${CURVE_H} Z`);
    return cmds.join(' ');
  };

  const histPaths = useMemo(
    () => ({
      r: buildHistPath(histogram.r),
      g: buildHistPath(histogram.g),
      b: buildHistPath(histogram.b),
      luma: buildHistPath(histogram.luma),
    }),
    [histogram]
  );

  const curvePath = useMemo(() => {
    const parts: string[] = [];
    for (let x = 0; x < 256; x += 2) {
      parts.push(`${x === 0 ? 'M' : 'L'} ${toSvgX(x).toFixed(1)} ${toSvgY(lut[x]).toFixed(1)}`);
    }
    parts.push(`L ${CURVE_W} ${toSvgY(lut[255]).toFixed(1)}`);
    return parts.join(' ');
  }, [lut]);

  const clientToCurve = (clientX: number, clientY: number): CurvePoint => {
    const svg = svgRef.current;
    if (!svg) return { x: 128, y: 128 };
    const rect = svg.getBoundingClientRect();
    const x = Math.max(0, Math.min(255, Math.round(((clientX - rect.left) / Math.max(1, rect.width)) * 255)));
    const y = Math.max(0, Math.min(255, Math.round((1 - (clientY - rect.top) / Math.max(1, rect.height)) * 255)));
    return { x, y };
  };

  const commitPoints = (nextPts: CurvePoint[], recordHistory: boolean) => {
    const sorted = [...nextPts].sort((a, b) => a.x - b.x);
    onChange({ ...params, [channel]: sorted }, recordHistory);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToCurve(e.clientX, e.clientY);
    let hitIdx = -1;
    let bestDist = 18;
    points.forEach((p, idx) => {
      const d = Math.hypot(p.x - pt.x, p.y - pt.y);
      if (d < bestDist) {
        bestDist = d;
        hitIdx = idx;
      }
    });

    if (hitIdx >= 0) {
      setDraggingIdx(hitIdx);
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      return;
    }

    // Add a new control point
    const next = [...points, pt].sort((a, b) => a.x - b.x);
    const newIdx = next.findIndex((p) => p.x === pt.x && p.y === pt.y);
    commitPoints(next, false);
    setDraggingIdx(newIdx >= 0 ? newIdx : null);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingIdx === null) return;
    const pt = clientToCurve(e.clientX, e.clientY);
    const next = points.map((p, idx) => {
      if (idx !== draggingIdx) return p;
      const minX = idx === 0 ? 0 : Math.min(254, points[idx - 1].x + 2);
      const maxX = idx === points.length - 1 ? 255 : Math.max(1, points[idx + 1].x - 2);
      return {
        x: Math.max(minX, Math.min(maxX, pt.x)),
        y: pt.y,
      };
    });
    commitPoints(next, false);
  };

  const handlePointerUp = () => {
    if (draggingIdx === null) return;
    setDraggingIdx(null);
    commitPoints(points, true);
  };

  const removePoint = (idx: number) => {
    if (points.length <= 2 || idx === 0 || idx === points.length - 1) return;
    const next = points.filter((_, i) => i !== idx);
    commitPoints(next, true);
  };

  return (
    <div data-curves-editor className="space-y-1.5">
      {/* Channel tabs */}
      <div className="grid grid-cols-4 gap-1">
        {(
          [
            ['rgb', 'Master RGB'],
            ['r', 'Red'],
            ['g', 'Green'],
            ['b', 'Blue'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            data-curve-channel={k}
            onClick={() => setChannel(k)}
            className={`rounded-lg border border-[#3B1F16] py-0.5 text-[10px] font-extrabold ${
              channel === k ? 'bg-[#FFD23F] text-[#3B1F16]' : 'bg-white text-[#5C3629]'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* Full-Width Interactive SVG Curve Grid + Live RGB Histogram Backdrop */}
      <div className="overflow-hidden rounded-xl border-2 border-[#3B1F16] bg-[#FFFDF8] p-1">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${CURVE_W} ${CURVE_H}`}
          className="block h-[104px] w-full cursor-crosshair touch-none select-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {/* Quarter grid */}
          {[64, 128, 192].map((g) => (
            <React.Fragment key={g}>
              <line x1={toSvgX(g)} y1={0} x2={toSvgX(g)} y2={CURVE_H} stroke="#3B1F16" strokeOpacity={0.12} />
              <line x1={0} y1={toSvgY(g)} x2={CURVE_W} y2={toSvgY(g)} stroke="#3B1F16" strokeOpacity={0.12} />
            </React.Fragment>
          ))}
          {/* Reference neutral diagonal */}
          <line x1={0} y1={CURVE_H} x2={CURVE_W} y2={0} stroke="#3B1F16" strokeOpacity={0.22} strokeDasharray="4 4" />
          {/* Live RGB histogram backdrop */}
          {channel === 'rgb' ? (
            <>
              <path d={histPaths.r} fill="#EF4444" fillOpacity={0.24} />
              <path d={histPaths.g} fill="#22C55E" fillOpacity={0.22} />
              <path d={histPaths.b} fill="#3B82F6" fillOpacity={0.24} />
              <path d={histPaths.luma} fill="#3B1F16" fillOpacity={0.12} />
            </>
          ) : (
            <path d={histPaths[channel]} fill={channelColor[channel]} fillOpacity={0.26} />
          )}
          {/* Smooth cubic spline path */}
          <path
            d={curvePath}
            fill="none"
            stroke={channelColor[channel]}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          {/* Control point handles */}
          {points.map((pt, idx) => (
            <circle
              key={`${idx}-${pt.x}`}
              cx={toSvgX(pt.x)}
              cy={toSvgY(pt.y)}
              r={draggingIdx === idx ? 6 : 4.5}
              fill={draggingIdx === idx ? '#FFD23F' : '#FFFFFF'}
              stroke={channelColor[channel]}
              strokeWidth={2.2}
              onDoubleClick={(e) => {
                e.stopPropagation();
                removePoint(idx);
              }}
            />
          ))}
        </svg>
        <p className="text-center text-[9px] font-bold text-[#6B4436]">
          Live RGB Histogram • Click to add pin • Drag to sculpt • Double-click pin to delete
        </p>
      </div>

      {/* Curve Presets */}
      <div className="flex flex-wrap gap-1">
        {CURVE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-curve-preset={preset.id}
            onClick={() =>
              onChange(
                {
                  rgb: preset.rgb.map((p) => ({ ...p })),
                  r: (preset.r ?? [{ x: 0, y: 0 }, { x: 255, y: 255 }]).map((p) => ({ ...p })),
                  g: (preset.g ?? [{ x: 0, y: 0 }, { x: 255, y: 255 }]).map((p) => ({ ...p })),
                  b: (preset.b ?? [{ x: 0, y: 0 }, { x: 255, y: 255 }]).map((p) => ({ ...p })),
                },
                true
              )
            }
            className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[9px] font-extrabold hover:bg-[#FFD23F]"
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
};

// ============================================================================
// Main Adjustment Inspector Component (All 15 GPU Adjustments)
// ============================================================================

export const AdjustmentInspector: React.FC<AdjustmentInspectorProps> = ({ engine, snap }) => {
  const [catFilter, setCatFilter] = useState<'All' | 'Light' | 'Color' | 'Creative'>('All');
  const [pickerExpanded, setPickerExpanded] = useState(false);
  const [levelsChannel, setLevelsChannel] = useState<LevelsChannelKey>('rgb');
  const [hslBand, setHslBand] = useState<'master' | HslBandKey>('master');
  const [balanceRange, setBalanceRange] = useState<'shadows' | 'midtones' | 'highlights'>('midtones');
  const [mixerOutCh, setMixerOutCh] = useState<'r' | 'g' | 'b'>('r');
  const [cubeError, setCubeError] = useState<string | null>(null);
  const cubeInputRef = useRef<HTMLInputElement | null>(null);

  const flatIds = flattenLayerIdsBottomToTop(snap.doc);
  const adjLayers: StudioLayerNode[] = flatIds
    .map((id) => snap.doc.layersById[id])
    .filter((l): l is StudioLayerNode => Boolean(l && l.kind === 'adjustment' && l.adjustment));

  const activeLayer = snap.activeLayerId ? snap.doc.layersById[snap.activeLayerId] : null;
  const selectedAdjLayer =
    activeLayer?.kind === 'adjustment' && activeLayer.adjustment
      ? activeLayer
      : adjLayers[adjLayers.length - 1] ?? null;

  const showHistogram =
    selectedAdjLayer?.adjustment?.type === 'levels' || selectedAdjLayer?.adjustment?.type === 'curves';

  const histogram = useMemo(() => {
    if (!showHistogram) return null;
    return engine.computeDocumentHistogram();
    // Recompute cleanly when document snapshot version changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, snap.version, showHistogram]);

  const filteredMeta =
    catFilter === 'All'
      ? PHASE3_ADJUSTMENT_META
      : PHASE3_ADJUSTMENT_META.filter((m) => m.category === catFilter);

  const updateParams = (
    layer: StudioLayerNode,
    nextParams: Record<string, unknown>,
    recordHistory = false,
    label?: string
  ) => {
    if (!layer.adjustment || layer.adjustment.type === 'basic-glow') return;
    engine.updateAdjustmentConfig(
      layer.id,
      {
        type: layer.adjustment.type,
        params: nextParams as Extract<AdjustmentConfig, { params: unknown }>['params'],
      } as AdjustmentConfig,
      recordHistory,
      label
    );
  };

  const handleCubeImport = async (file: File | undefined) => {
    if (!file || !selectedAdjLayer || selectedAdjLayer.adjustment?.type !== 'lut-3d') return;
    setCubeError(null);
    try {
      const text = await file.text();
      const parsed = parseCubeLUT(text);
      updateParams(
        selectedAdjLayer,
        {
          ...selectedAdjLayer.adjustment.params,
          presetId: 'custom',
          customCubeTitle: parsed.title || file.name,
          customCubeText: text,
        },
        true,
        `Loaded .cube LUT "${parsed.title || file.name}"`
      );
    } catch (err) {
      setCubeError(err instanceof Error ? err.message : 'Could not read .cube LUT file.');
    }
  };

  const showFullPicker = !selectedAdjLayer || pickerExpanded;
  const quickShortNames: Partial<Record<Phase3AdjustmentType, string>> = {
    levels: 'Levels',
    curves: 'Curves',
    'hue-saturation': '8-Band HSL',
    'lut-3d': '3D LUT',
  };
  const quickMeta = PHASE3_ADJUSTMENT_META.filter((m) => Boolean(quickShortNames[m.type]));

  return (
    <div data-adjustment-inspector className="space-y-2 text-xs">
      {/* Add Non-Destructive Adjustment Layer Picker (All 15 Types) */}
      <div className="space-y-1.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-2">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <p className="flex items-center gap-1 font-display text-xs font-extrabold text-[#3B1F16]">
            <Sparkles className="h-3.5 w-3.5 text-[#FF5470]" /> 15 Color &amp; Light Layers
          </p>
          <div className="flex items-center gap-1">
            {showFullPicker && (
              <div className="flex gap-0.5 rounded-lg border border-[#3B1F16] bg-white p-0.5">
                {(['All', 'Light', 'Color', 'Creative'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCatFilter(cat)}
                    className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${
                      catFilter === cat ? 'bg-[#FFD23F] text-[#3B1F16]' : 'text-[#5C3629]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
            {selectedAdjLayer && (
              <button
                type="button"
                data-toggle-adj-picker
                onClick={() => setPickerExpanded((v) => !v)}
                className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[9px] font-extrabold hover:bg-[#FFD23F]"
              >
                {pickerExpanded ? 'Hide List' : 'All 15 ▾'}
              </button>
            )}
          </div>
        </div>

        <div className={showFullPicker ? 'grid grid-cols-2 gap-1 sm:grid-cols-3' : 'grid grid-cols-2 gap-1 sm:grid-cols-4'}>
          {(showFullPicker ? filteredMeta : quickMeta).map((meta) => (
            <button
              key={meta.type}
              type="button"
              data-add-adj={meta.type}
              title={`${meta.proLabel}: ${meta.description}`}
              onClick={() => {
                engine.addAdjustmentLayer(meta.type);
                setPickerExpanded(false);
              }}
              className="min-w-0 truncate rounded-lg border border-[#3B1F16] bg-white px-1.5 py-1 text-left text-[10px] font-extrabold text-[#3B1F16] transition-colors hover:bg-[#FFD23F]"
            >
              + {showFullPicker ? meta.label : quickShortNames[meta.type] ?? meta.label}
            </button>
          ))}
        </div>

        {/* Active Adjustment Layer Quick-Switcher */}
        {adjLayers.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 border-t border-[#3B1F16]/15 pt-1.5">
            <span className="text-[9px] font-extrabold uppercase tracking-wide text-[#6B4436]">
              On Canvas:
            </span>
            {adjLayers.map((l) => (
              <button
                key={l.id}
                type="button"
                data-select-adj-layer={l.id}
                onClick={() => engine.setActiveLayer(l.id)}
                className={`max-w-[140px] truncate rounded-full border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                  selectedAdjLayer?.id === l.id
                    ? 'bg-[#FF85B3] text-[#3B1F16]'
                    : 'bg-white text-[#5C3629] hover:bg-[#FFF8D6]'
                }`}
              >
                {l.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Live Editor for Selected Adjustment Layer */}
      {selectedAdjLayer && selectedAdjLayer.adjustment && (
        <div
          data-active-adj-editor={selectedAdjLayer.adjustment.type}
          className="space-y-1.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2"
        >
          {/* Header Bar */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="min-w-0">
              <p className="truncate font-display text-xs font-extrabold text-[#3B1F16]">
                {selectedAdjLayer.name}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => engine.toggleLayerVisibility(selectedAdjLayer.id)}
                title={selectedAdjLayer.visible ? 'Hide adjustment' : 'Show adjustment'}
                className="rounded-lg border border-[#3B1F16] bg-white p-1 hover:bg-[#FFD23F]"
              >
                {selectedAdjLayer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-50" />}
              </button>
              <button
                type="button"
                onClick={() => engine.resetAdjustmentLayer(selectedAdjLayer.id)}
                title="Reset sliders"
                className="rounded-lg border border-[#3B1F16] bg-white p-1 hover:bg-[#FFD23F]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => engine.deleteLayer(selectedAdjLayer.id)}
                title="Remove adjustment layer"
                className="rounded-lg border border-[#3B1F16] bg-white p-1 text-[#FF5470] hover:bg-[#FFF0F6]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Layer-Level Opacity, Blend Mode, Clipping & Blend If */}
          <div className="space-y-1.5 rounded-xl border border-[#3B1F16]/25 bg-white p-2">
            <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold">
              <span>See-Through (Opacity): {selectedAdjLayer.opacity}%</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => engine.toggleClippingMask(selectedAdjLayer.id)}
                  className={`inline-flex items-center gap-0.5 rounded border border-[#3B1F16] px-1.5 py-0.5 text-[9px] font-extrabold ${
                    selectedAdjLayer.clippingMask ? 'bg-[#57CC99]' : 'bg-[#FFF9F2]'
                  }`}
                  title="Affect only the layer right below"
                >
                  <Link2 className="h-2.5 w-2.5" /> Clip Below
                </button>
                <button
                  type="button"
                  onClick={() => engine.openBlendIfModal(selectedAdjLayer.id)}
                  className="inline-flex items-center gap-0.5 rounded border border-[#3B1F16] bg-[#FFF9F2] px-1.5 py-0.5 text-[9px] font-extrabold hover:bg-[#FFD23F]"
                >
                  <Sliders className="h-2.5 w-2.5" /> Blend If
                </button>
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={selectedAdjLayer.opacity}
              onChange={(e) =>
                engine.updateLayer(selectedAdjLayer.id, { opacity: Number(e.target.value) }, false)
              }
              onPointerUp={() =>
                engine.updateLayer(selectedAdjLayer.id, { opacity: selectedAdjLayer.opacity }, true, 'Changed Adjustment Opacity')
              }
              className="pig-slider"
            />
            <div className="flex items-center gap-1.5">
              <span className="shrink-0 text-[10px] font-extrabold text-[#5C3629]">Blend Style:</span>
              <select
                value={selectedAdjLayer.blendMode}
                onChange={(e) =>
                  engine.updateLayer(
                    selectedAdjLayer.id,
                    { blendMode: e.target.value as BlendMode27 },
                    true,
                    'Changed Adjustment Blend Style'
                  )
                }
                className="comic-input min-w-0 flex-1 py-0.5 text-[10px] font-bold"
              >
                {BLEND_MODE_META.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label} — {m.plainHint}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 1. BRIGHTNESS / CONTRAST */}
          {selectedAdjLayer.adjustment.type === 'brightness-contrast' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const b = asNum(p, 'brightness', 0);
            const c = asNum(p, 'contrast', 0);
            const legacy = asBool(p, 'legacy', false);
            return (
              <div className="space-y-2">
                <div>
                  <label className="font-bold">Brightness: {b > 0 ? `+${b}` : b}</label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={b}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, brightness: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, brightness: b }, true)}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="font-bold">Contrast Punch: {c > 0 ? `+${c}` : c}</label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={c}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, contrast: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, contrast: c }, true)}
                    className="pig-slider"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold">
                  <input
                    type="checkbox"
                    checked={legacy}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, legacy: e.target.checked }, true)}
                    className="accent-[#FF5470]"
                  />
                  Use Classic Linear Contrast (Legacy)
                </label>
              </div>
            );
          })()}

          {/* 2. LEVELS + LIVE RGB HISTOGRAM */}
          {selectedAdjLayer.adjustment.type === 'levels' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const prefix = levelsChannel === 'rgb' ? '' : levelsChannel;
            const k = (base: string) =>
              prefix ? `${prefix}${base[0].toUpperCase()}${base.slice(1)}` : base;
            const inB = asNum(p, k('inBlack'), 0);
            const gamma = asNum(p, k('gamma'), 1);
            const inW = asNum(p, k('inWhite'), 255);
            const outB = asNum(p, k('outBlack'), 0);
            const outW = asNum(p, k('outWhite'), 255);
            return (
              <div className="space-y-2">
                {histogram && (
                  <LiveRgbHistogram
                    histogram={histogram}
                    markers={{ inBlack: inB, gamma, inWhite: inW }}
                  />
                )}
                <div className="grid grid-cols-4 gap-1">
                  {(['rgb', 'r', 'g', 'b'] as const).map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setLevelsChannel(ch)}
                      className={`rounded-lg border border-[#3B1F16] py-0.5 text-[10px] font-extrabold uppercase ${
                        levelsChannel === ch ? 'bg-[#FFD23F]' : 'bg-white'
                      }`}
                    >
                      {ch === 'rgb' ? 'Master' : ch.toUpperCase()}
                    </button>
                  ))}
                </div>
                <div>
                  <label className="font-bold">Shadow Black Point: {inB}</label>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, inW - 2)}
                    value={inB}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, [k('inBlack')]: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, [k('inBlack')]: inB }, true)}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="font-bold">Midtone Lift (Gamma): {gamma.toFixed(2)}</label>
                  <input
                    type="range"
                    min={0.2}
                    max={3.0}
                    step={0.02}
                    value={gamma}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, [k('gamma')]: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, [k('gamma')]: gamma }, true)}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="font-bold">Highlight White Point: {inW}</label>
                  <input
                    type="range"
                    min={Math.min(254, inB + 2)}
                    max={255}
                    value={inW}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, [k('inWhite')]: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, [k('inWhite')]: inW }, true)}
                    className="pig-slider"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="font-bold text-[10px]">Output Fade Black: {outB}</label>
                    <input
                      type="range"
                      min={0}
                      max={255}
                      value={outB}
                      onChange={(e) => updateParams(selectedAdjLayer, { ...p, [k('outBlack')]: Number(e.target.value) }, false)}
                      onPointerUp={() => updateParams(selectedAdjLayer, { ...p, [k('outBlack')]: outB }, true)}
                      className="pig-slider"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-[10px]">Output Cap White: {outW}</label>
                    <input
                      type="range"
                      min={0}
                      max={255}
                      value={outW}
                      onChange={(e) => updateParams(selectedAdjLayer, { ...p, [k('outWhite')]: Number(e.target.value) }, false)}
                      onPointerUp={() => updateParams(selectedAdjLayer, { ...p, [k('outWhite')]: outW }, true)}
                      className="pig-slider"
                    />
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 3. CURVES (Interactive Cubic Spline + Live Histogram) */}
          {selectedAdjLayer.adjustment.type === 'curves' && histogram && (
            <InteractiveCurvesEditor
              params={selectedAdjLayer.adjustment.params}
              histogram={histogram}
              onChange={(nextParams, record) => updateParams(selectedAdjLayer, nextParams, record, 'Edited Tone Curves')}
            />
          )}

          {/* 4. EXPOSURE / OFFSET / GAMMA */}
          {selectedAdjLayer.adjustment.type === 'exposure' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const exposure = asNum(p, 'exposure', 0);
            const offset = asNum(p, 'offset', 0);
            const gamma = asNum(p, 'gamma', 1);
            return (
              <div className="space-y-2">
                <div>
                  <label className="font-bold">Camera Exposure (EV): {exposure >= 0 ? `+${exposure.toFixed(2)}` : exposure.toFixed(2)}</label>
                  <input
                    type="range"
                    min={-4}
                    max={4}
                    step={0.05}
                    value={exposure}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, exposure: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, exposure }, true)}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="font-bold">Shadow Offset: {offset.toFixed(2)}</label>
                  <input
                    type="range"
                    min={-0.4}
                    max={0.4}
                    step={0.01}
                    value={offset}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, offset: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, offset }, true)}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="font-bold">Gamma Curve: {gamma.toFixed(2)}</label>
                  <input
                    type="range"
                    min={0.2}
                    max={3.0}
                    step={0.02}
                    value={gamma}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, gamma: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, gamma }, true)}
                    className="pig-slider"
                  />
                </div>
              </div>
            );
          })()}

          {/* 5. VIBRANCE / SATURATION */}
          {selectedAdjLayer.adjustment.type === 'vibrance' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const vibrance = asNum(p, 'vibrance', 0);
            const saturation = asNum(p, 'saturation', 0);
            return (
              <div className="space-y-2">
                <div>
                  <label className="font-bold">Smart Vibrance: {vibrance > 0 ? `+${vibrance}` : vibrance}</label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={vibrance}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, vibrance: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, vibrance }, true)}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="font-bold">Overall Saturation: {saturation > 0 ? `+${saturation}` : saturation}</label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={saturation}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, saturation: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, saturation }, true)}
                    className="pig-slider"
                  />
                </div>
              </div>
            );
          })()}

          {/* 6. HUE / SATURATION / LIGHTNESS (Master + 8 Color Bands) */}
          {selectedAdjLayer.adjustment.type === 'hue-saturation' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const bands = getHslBandsFromParams(p);
            const colorize = asBool(p, 'colorize', false);
            const isMaster = hslBand === 'master';
            const curH = isMaster ? asNum(p, 'masterHue', 0) : bands[hslBand].hue;
            const curS = isMaster ? asNum(p, 'masterSat', 0) : bands[hslBand].sat;
            const curL = isMaster ? asNum(p, 'masterLight', 0) : bands[hslBand].lum;

            const setVal = (field: 'hue' | 'sat' | 'lum', val: number, record: boolean) => {
              if (isMaster) {
                const key = field === 'hue' ? 'masterHue' : field === 'sat' ? 'masterSat' : 'masterLight';
                updateParams(selectedAdjLayer, { ...p, [key]: val }, record);
              } else {
                const nextBands = { ...bands, [hslBand]: { ...bands[hslBand], [field]: val } };
                updateParams(selectedAdjLayer, { ...p, bands: nextBands }, record);
              }
            };

            return (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setHslBand('master')}
                    className={`rounded-full border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
                      isMaster ? 'bg-[#FFD23F]' : 'bg-white'
                    }`}
                  >
                    Master
                  </button>
                  {HSL_BAND_ORDER.map((b) => (
                    <button
                      key={b.key}
                      type="button"
                      data-hsl-band={b.key}
                      onClick={() => setHslBand(b.key)}
                      className={`inline-flex items-center gap-1 rounded-full border border-[#3B1F16] px-1.5 py-0.5 text-[9px] font-extrabold ${
                        hslBand === b.key ? 'bg-[#FFD23F]' : 'bg-white'
                      }`}
                    >
                      <span
                        className="inline-block h-2 w-2 rounded-full border border-[#3B1F16]/40"
                        style={{ backgroundColor: b.swatch }}
                      />
                      {b.label}
                    </button>
                  ))}
                </div>
                <div>
                  <label className="font-bold">Hue Shift: {curH}°</label>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={curH}
                    onChange={(e) => setVal('hue', Number(e.target.value), false)}
                    onPointerUp={() => setVal('hue', curH, true)}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="font-bold">Color Richness (Sat): {curS > 0 ? `+${curS}` : curS}</label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={curS}
                    onChange={(e) => setVal('sat', Number(e.target.value), false)}
                    onPointerUp={() => setVal('sat', curS, true)}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="font-bold">Brightness (Lightness): {curL > 0 ? `+${curL}` : curL}</label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={curL}
                    onChange={(e) => setVal('lum', Number(e.target.value), false)}
                    onPointerUp={() => setVal('lum', curL, true)}
                    className="pig-slider"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold">
                  <input
                    type="checkbox"
                    checked={colorize}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, colorize: e.target.checked }, true)}
                    className="accent-[#FF5470]"
                  />
                  Single-Tint Colorize Mode
                </label>
              </div>
            );
          })()}

          {/* 7. COLOR BALANCE (Shadows / Midtones / Highlights) */}
          {selectedAdjLayer.adjustment.type === 'color-balance' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const crKey = `${balanceRange}CyanRed`;
            const mgKey = `${balanceRange}MagentaGreen`;
            const ybKey = `${balanceRange}YellowBlue`;
            const cr = asNum(p, crKey, 0);
            const mg = asNum(p, mgKey, 0);
            const yb = asNum(p, ybKey, 0);
            const pres = asBool(p, 'preserveLuminosity', true);
            return (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-1">
                  {(['shadows', 'midtones', 'highlights'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setBalanceRange(r)}
                      className={`rounded-lg border border-[#3B1F16] py-1 text-[10px] font-extrabold capitalize ${
                        balanceRange === r ? 'bg-[#FFD23F]' : 'bg-white'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <div>
                  <label className="flex justify-between font-bold">
                    <span>Cyan ↔ Red</span>
                    <span>{cr > 0 ? `+${cr}` : cr}</span>
                  </label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={cr}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, [crKey]: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, [crKey]: cr }, true)}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="flex justify-between font-bold">
                    <span>Magenta ↔ Green</span>
                    <span>{mg > 0 ? `+${mg}` : mg}</span>
                  </label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={mg}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, [mgKey]: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, [mgKey]: mg }, true)}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="flex justify-between font-bold">
                    <span>Yellow ↔ Blue</span>
                    <span>{yb > 0 ? `+${yb}` : yb}</span>
                  </label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={yb}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, [ybKey]: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, [ybKey]: yb }, true)}
                    className="pig-slider"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold">
                  <input
                    type="checkbox"
                    checked={pres}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, preserveLuminosity: e.target.checked }, true)}
                    className="accent-[#FF5470]"
                  />
                  Keep Natural Brightness (Preserve Luminosity)
                </label>
              </div>
            );
          })()}

          {/* 8. BLACK & WHITE (6-Color Mixer + Tint) */}
          {selectedAdjLayer.adjustment.type === 'black-white' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const tintOn = asBool(p, 'tintEnabled', false);
            const tintColor = asStr(p, 'tintColor', '#E5C39C');
            const tintAmt = asNum(p, 'tintAmount', 35);
            return (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-x-2.5 gap-y-1">
                  {(
                    [
                      ['reds', 'Reds', 40],
                      ['yellows', 'Yellows', 60],
                      ['greens', 'Greens', 40],
                      ['cyans', 'Cyans', 60],
                      ['blues', 'Blues', 20],
                      ['magentas', 'Magentas', 80],
                    ] as const
                  ).map(([k, lbl, defVal]) => {
                    const val = asNum(p, k, defVal);
                    return (
                      <div key={k}>
                        <label className="text-[10px] font-bold">
                          {lbl}: {val}%
                        </label>
                        <input
                          type="range"
                          min={-150}
                          max={250}
                          value={val}
                          onChange={(e) => updateParams(selectedAdjLayer, { ...p, [k]: Number(e.target.value) }, false)}
                          onPointerUp={() => updateParams(selectedAdjLayer, { ...p, [k]: val }, true)}
                          className="pig-slider"
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <label className="flex items-center gap-1 text-[11px] font-bold">
                    <input
                      type="checkbox"
                      checked={tintOn}
                      onChange={(e) => updateParams(selectedAdjLayer, { ...p, tintEnabled: e.target.checked }, true)}
                      className="accent-[#FF5470]"
                    />
                    Sepia / Color Tint
                  </label>
                  {tintOn && (
                    <input
                      type="color"
                      value={tintColor}
                      onChange={(e) => updateParams(selectedAdjLayer, { ...p, tintColor: e.target.value }, false)}
                    />
                  )}
                </div>
                {tintOn && (
                  <div>
                    <label className="text-[10px] font-bold">Tint Strength: {tintAmt}%</label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={tintAmt}
                      onChange={(e) => updateParams(selectedAdjLayer, { ...p, tintAmount: Number(e.target.value) }, false)}
                      onPointerUp={() => updateParams(selectedAdjLayer, { ...p, tintAmount: tintAmt }, true)}
                      className="pig-slider"
                    />
                  </div>
                )}
              </div>
            );
          })()}

          {/* 9. PHOTO FILTER */}
          {selectedAdjLayer.adjustment.type === 'photo-filter' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const color = asStr(p, 'color', '#EC8A00');
            const density = asNum(p, 'density', 28);
            const pres = asBool(p, 'preserveLuminosity', true);
            return (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1">
                  {PHOTO_FILTER_PRESETS.map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      onClick={() => updateParams(selectedAdjLayer, { ...p, preset: pr.id, color: pr.color }, true)}
                      className={`inline-flex items-center gap-1 rounded-full border border-[#3B1F16] px-2 py-0.5 text-[9px] font-extrabold ${
                        color.toLowerCase() === pr.color.toLowerCase() ? 'bg-[#FFD23F]' : 'bg-white'
                      }`}
                    >
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full border border-[#3B1F16]/40"
                        style={{ backgroundColor: pr.color }}
                      />
                      {pr.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-[10px] font-bold">Custom Glass Tint:</label>
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, preset: 'custom', color: e.target.value }, false)}
                  />
                </div>
                <div>
                  <label className="font-bold">Filter Strength (Density): {density}%</label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={density}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, density: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, density }, true)}
                    className="pig-slider"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold">
                  <input
                    type="checkbox"
                    checked={pres}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, preserveLuminosity: e.target.checked }, true)}
                    className="accent-[#FF5470]"
                  />
                  Keep Original Brightness
                </label>
              </div>
            );
          })()}

          {/* 10. CHANNEL MIXER */}
          {selectedAdjLayer.adjustment.type === 'channel-mixer' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const mono = asBool(p, 'monochrome', false);
            const ch = mono ? 'r' : mixerOutCh;
            const rVal = asNum(p, `${ch}r`, ch === 'r' ? 100 : 0);
            const gVal = asNum(p, `${ch}g`, ch === 'g' ? 100 : 0);
            const bVal = asNum(p, `${ch}b`, ch === 'b' ? 100 : 0);
            const cVal = asNum(p, `${ch}Const`, 0);
            return (
              <div className="space-y-2">
                {!mono && (
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['r', 'Red Out'],
                        ['g', 'Green Out'],
                        ['b', 'Blue Out'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setMixerOutCh(k)}
                        className={`rounded-lg border border-[#3B1F16] py-1 text-[10px] font-extrabold ${
                          mixerOutCh === k ? 'bg-[#FFD23F]' : 'bg-white'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}
                {(
                  [
                    [`${ch}r`, 'Red Source', rVal],
                    [`${ch}g`, 'Green Source', gVal],
                    [`${ch}b`, 'Blue Source', bVal],
                    [`${ch}Const`, 'Constant Lift', cVal],
                  ] as const
                ).map(([key, lbl, val]) => (
                  <div key={key}>
                    <label className="font-bold">
                      {lbl}: {val}%
                    </label>
                    <input
                      type="range"
                      min={-200}
                      max={200}
                      value={val}
                      onChange={(e) => updateParams(selectedAdjLayer, { ...p, [key]: Number(e.target.value) }, false)}
                      onPointerUp={() => updateParams(selectedAdjLayer, { ...p, [key]: val }, true)}
                      className="pig-slider"
                    />
                  </div>
                ))}
                <label className="flex items-center gap-1.5 text-[11px] font-bold">
                  <input
                    type="checkbox"
                    checked={mono}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, monochrome: e.target.checked }, true)}
                    className="accent-[#FF5470]"
                  />
                  Monochrome Grayscale Mix
                </label>
              </div>
            );
          })()}

          {/* 11. GRADIENT MAP */}
          {selectedAdjLayer.adjustment.type === 'gradient-map' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const stops = asStops(p);
            const reverse = asBool(p, 'reverse', false);
            const cssStops = [...stops]
              .sort((a, b) => a.offset - b.offset)
              .map((s) => `${s.color} ${Math.round((reverse ? 1 - s.offset : s.offset) * 100)}%`)
              .join(', ');
            return (
              <div className="space-y-2">
                <div
                  className="h-5 w-full rounded-lg border-2 border-[#3B1F16]"
                  style={{ background: `linear-gradient(90deg, ${cssStops})` }}
                />
                <div className="flex flex-wrap gap-1">
                  {GRADIENT_MAP_PRESETS.map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      onClick={() =>
                        updateParams(
                          selectedAdjLayer,
                          { ...p, presetId: pr.id, stops: pr.stops.map((s) => ({ ...s })) },
                          true
                        )
                      }
                      className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                    >
                      {pr.label}
                    </button>
                  ))}
                </div>
                <div className="space-y-1">
                  {stops.map((st, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={st.color}
                        onChange={(e) => {
                          const next = stops.map((s, i) => (i === idx ? { ...s, color: e.target.value } : s));
                          updateParams(selectedAdjLayer, { ...p, stops: next }, false);
                        }}
                      />
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(st.offset * 100)}
                        onChange={(e) => {
                          const next = stops.map((s, i) =>
                            i === idx ? { ...s, offset: Number(e.target.value) / 100 } : s
                          );
                          updateParams(selectedAdjLayer, { ...p, stops: next }, false);
                        }}
                        className="pig-slider min-w-0 flex-1"
                      />
                      <span className="w-7 text-right text-[10px] font-bold">{Math.round(st.offset * 100)}%</span>
                    </div>
                  ))}
                </div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold">
                  <input
                    type="checkbox"
                    checked={reverse}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, reverse: e.target.checked }, true)}
                    className="accent-[#FF5470]"
                  />
                  Flip Shadow / Highlight Direction
                </label>
              </div>
            );
          })()}

          {/* 12. POSTERIZE */}
          {selectedAdjLayer.adjustment.type === 'posterize' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const levels = asNum(p, 'levels', 6);
            return (
              <div>
                <label className="font-bold">Color Steps (Levels): {levels}</label>
                <input
                  type="range"
                  min={2}
                  max={32}
                  value={levels}
                  onChange={(e) => updateParams(selectedAdjLayer, { ...p, levels: Number(e.target.value) }, false)}
                  onPointerUp={() => updateParams(selectedAdjLayer, { ...p, levels }, true)}
                  className="pig-slider"
                />
              </div>
            );
          })()}

          {/* 13. THRESHOLD */}
          {selectedAdjLayer.adjustment.type === 'threshold' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const level = asNum(p, 'level', 128);
            return (
              <div>
                <label className="font-bold">Ink Cutoff Level: {level}</label>
                <input
                  type="range"
                  min={0}
                  max={255}
                  value={level}
                  onChange={(e) => updateParams(selectedAdjLayer, { ...p, level: Number(e.target.value) }, false)}
                  onPointerUp={() => updateParams(selectedAdjLayer, { ...p, level }, true)}
                  className="pig-slider"
                />
              </div>
            );
          })()}

          {/* 14. INVERT */}
          {selectedAdjLayer.adjustment.type === 'invert' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const amount = asNum(p, 'amount', 100);
            const invR = asBool(p, 'invertR', true);
            const invG = asBool(p, 'invertG', true);
            const invB = asBool(p, 'invertB', true);
            return (
              <div className="space-y-2">
                <div>
                  <label className="font-bold">Negative Strength: {amount}%</label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={amount}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, amount: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, amount }, true)}
                    className="pig-slider"
                  />
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] font-bold">
                  {(
                    [
                      ['invertR', 'Red', invR],
                      ['invertG', 'Green', invG],
                      ['invertB', 'Blue', invB],
                    ] as const
                  ).map(([k, lbl, val]) => (
                    <label key={k} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={val}
                        onChange={(e) => updateParams(selectedAdjLayer, { ...p, [k]: e.target.checked }, true)}
                        className="accent-[#FF5470]"
                      />
                      {lbl}
                    </label>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* 15. 3D LUT (12 Built-in Movie Looks + .cube Import) */}
          {selectedAdjLayer.adjustment.type === 'lut-3d' && (() => {
            const p = selectedAdjLayer.adjustment.params;
            const presetId = asStr(p, 'presetId', 'teal-orange');
            const intensity = asNum(p, 'intensity', 85);
            const customTitle = asStr(p, 'customCubeTitle', '');
            return (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">12 Built-In Movie Looks</span>
                  <button
                    type="button"
                    data-import-cube-btn
                    onClick={() => cubeInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-[#FFD23F] px-2 py-0.5 text-[10px] font-extrabold"
                  >
                    <Upload className="h-3 w-3" /> Import .cube
                  </button>
                  <input
                    ref={cubeInputRef}
                    type="file"
                    accept=".cube,.txt"
                    className="hidden"
                    onChange={(e) => {
                      void handleCubeImport(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </div>
                {cubeError && (
                  <p className="rounded-lg border border-[#FF5470] bg-[#FFF0F6] px-2 py-1 text-[10px] font-bold text-[#9F1239]">
                    {cubeError}
                  </p>
                )}
                {presetId === 'custom' && customTitle && (
                  <div className="rounded-lg border border-[#3B1F16] bg-[#DCFCE7] px-2 py-1 text-[10px] font-extrabold text-[#166534]">
                    Active Custom .cube LUT: {customTitle}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-1">
                  {STUDIO_BUILTIN_LUTS.map((look) => (
                    <button
                      key={look.id}
                      type="button"
                      data-lut-preset={look.id}
                      onClick={() => updateParams(selectedAdjLayer, { ...p, presetId: look.id }, true, `Applied ${look.name} LUT`)}
                      className={`flex min-w-0 items-center gap-1.5 rounded-lg border border-[#3B1F16] px-1.5 py-1 text-left text-[10px] font-extrabold ${
                        presetId === look.id ? 'bg-[#FFD23F]' : 'bg-white hover:bg-[#FFF0F6]'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-[#3B1F16]/40"
                        style={{
                          background: `linear-gradient(135deg, ${look.swatch[0]} 0%, ${look.swatch[1]} 100%)`,
                        }}
                      />
                      <span className="min-w-0 truncate">{look.name}</span>
                    </button>
                  ))}
                </div>
                <div>
                  <label className="font-bold">Look Strength: {intensity}%</label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={intensity}
                    onChange={(e) => updateParams(selectedAdjLayer, { ...p, intensity: Number(e.target.value) }, false)}
                    onPointerUp={() => updateParams(selectedAdjLayer, { ...p, intensity }, true)}
                    className="pig-slider"
                  />
                </div>
              </div>
            );
          })()}

          {/* Legacy basic-glow fallback */}
          {selectedAdjLayer.adjustment.type === 'basic-glow' && (() => {
            const adj = selectedAdjLayer.adjustment;
            return (
              <div className="space-y-1.5">
                {(
                  [
                    ['brightness', 'Brightness', 40, 180],
                    ['contrast', 'Contrast', 40, 200],
                    ['saturation', 'Color Pop', 0, 220],
                    ['hue', 'Hue Shift', -180, 180],
                    ['blur', 'Soft Blur', 0, 12],
                  ] as const
                ).map(([key, lbl, min, max]) => (
                  <div key={key}>
                    <label className="font-bold">
                      {lbl}: {adj[key]}
                    </label>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      value={adj[key]}
                      onChange={(e) =>
                        engine.updateAdjustmentConfig(
                          selectedAdjLayer.id,
                          { ...adj, [key]: Number(e.target.value) },
                          false
                        )
                      }
                      onPointerUp={() =>
                        engine.updateAdjustmentConfig(selectedAdjLayer.id, adj, true, `Adjusted ${lbl}`)
                      }
                      className="pig-slider"
                    />
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};
