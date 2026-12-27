import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  createDefaultSmartFilterMask,
  getSmartFilterMeta,
  registerPhase3Filters,
  renderSmartFilterPreviewDataUrl,
  SMART_FILTER_MASK_SHAPES,
  SMART_FILTER_META,
  type SmartFilterCategory,
} from '@/lib/studio/compositor/filterShaders';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  BLEND_MODE_META,
  flattenLayerIdsBottomToTop,
  type BlendMode27,
  type SmartFilterKind,
  type SmartFilterMaskShape,
  type SmartFilterNode,
  type StudioLayerNode,
} from '@/lib/studio/types';

registerPhase3Filters();

interface SmartFilterGalleryProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const SmartFilterGallery: React.FC<SmartFilterGalleryProps> = ({ engine, snap }) => {
  const [category, setCategory] = useState<'All' | SmartFilterCategory>('All');
  const [expandedFilterId, setExpandedFilterId] = useState<string | null>(null);
  const [manualTargetId, setManualTargetId] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Partial<Record<SmartFilterKind, string>>>({});

  const filterableLayers: StudioLayerNode[] = useMemo(() => {
    const flat = flattenLayerIdsBottomToTop(snap.doc);
    return flat
      .map((id) => snap.doc.layersById[id])
      .filter((l): l is StudioLayerNode => Boolean(l && l.kind !== 'adjustment'));
  }, [snap.doc]);

  const activeLayer = snap.activeLayerId ? snap.doc.layersById[snap.activeLayerId] : null;
  const targetLayer: StudioLayerNode | null = useMemo(() => {
    if (manualTargetId && snap.doc.layersById[manualTargetId] && snap.doc.layersById[manualTargetId].kind !== 'adjustment') {
      return snap.doc.layersById[manualTargetId];
    }
    if (activeLayer && activeLayer.kind !== 'adjustment') return activeLayer;
    return filterableLayers[0] ?? null;
  }, [manualTargetId, snap.doc.layersById, activeLayer, filterableLayers]);

  const visibleGallery = useMemo(
    () => (category === 'All' ? SMART_FILTER_META : SMART_FILTER_META.filter((m) => m.category === category)),
    [category]
  );

  // Generate instant live preview thumbnails for the visible Smart Filter Gallery cards
  const targetId = targetLayer?.id ?? '';
  const targetAssetId = targetLayer?.imageAssetId ?? '';
  useEffect(() => {
    if (typeof document === 'undefined' || !targetId) return;
    let cancelled = false;
    const base = engine.captureFilterPreviewBase(targetId, 68, 48);
    if (!base) return;

    const timer = setTimeout(() => {
      if (cancelled) return;
      const next: Partial<Record<SmartFilterKind, string>> = {};
      for (const meta of visibleGallery) {
        const url = renderSmartFilterPreviewDataUrl(base, meta.kind);
        if (url) next[meta.kind] = url;
      }
      if (!cancelled) {
        setThumbs((prev) => ({ ...prev, ...next }));
      }
    }, 30);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [engine, targetId, targetAssetId, visibleGallery]);

  const filters: SmartFilterNode[] = targetLayer?.smartFilters ?? [];

  const handleAttach = (kind: SmartFilterKind) => {
    if (!targetLayer) return;
    const created = engine.addSmartFilter(targetLayer.id, kind);
    if (created) setExpandedFilterId(created.id);
  };

  return (
    <div data-smart-filter-gallery className="space-y-2 text-xs">
      {/* Attached Smart Filter Stack */}
      <div className="space-y-1.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            <Wand2 className="h-3.5 w-3.5 text-[#FF5470]" /> Smart Filter Stack ({filters.length})
          </p>
          {filters.length > 0 && targetLayer && (
            <button
              type="button"
              onClick={() => engine.clearSmartFilters(targetLayer.id)}
              className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[9px] font-extrabold text-[#FF5470] hover:bg-[#FFF0F6]"
            >
              Clear All
            </button>
          )}
        </div>

        {/* Target layer selector */}
        {filterableLayers.length > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 text-[10px] font-extrabold text-[#5C3629]">Target Layer:</span>
            <select
              value={targetLayer?.id ?? ''}
              onChange={(e) => setManualTargetId(e.target.value)}
              className="comic-input min-w-0 flex-1 py-0.5 text-[10px] font-bold"
            >
              {filterableLayers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.smartFilters?.length ?? 0} filters)
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Active Stack Rows */}
        {filters.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#3B1F16]/35 bg-white/75 px-2.5 py-2 text-[10px] font-semibold text-[#6B4436]">
            No Smart Filters attached yet. Click any look in the Gallery below to stack non-destructive blur, sharpen, halftone, or distort effects!
          </p>
        ) : (
          <div data-smart-filter-stack className="space-y-1.5">
            {filters.map((sf, idx) => {
              const meta = getSmartFilterMeta(sf.kind);
              const isOpen = expandedFilterId === sf.id;
              const mask = sf.mask ?? createDefaultSmartFilterMask();
              return (
                <div
                  key={sf.id}
                  data-smart-filter-row={sf.id}
                  data-smart-filter-kind={sf.kind}
                  className="rounded-xl border-2 border-[#3B1F16] bg-white p-1.5"
                >
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => targetLayer && engine.toggleSmartFilter(targetLayer.id, sf.id)}
                      title={sf.enabled ? 'Turn off filter' : 'Turn on filter'}
                      className="rounded p-0.5 hover:bg-[#FFF0F6]"
                    >
                      {sf.enabled ? (
                        <Eye className="h-3.5 w-3.5 text-[#3B1F16]" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-[#3B1F16]/40" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedFilterId(isOpen ? null : sf.id)}
                      className="flex min-w-0 flex-1 items-center gap-1 text-left"
                    >
                      {isOpen ? (
                        <ChevronDown className="h-3 w-3 shrink-0" />
                      ) : (
                        <ChevronRight className="h-3 w-3 shrink-0" />
                      )}
                      <span className="min-w-0 truncate text-[10px] font-extrabold text-[#3B1F16]">
                        {meta.shortLabel}
                      </span>
                      <span className="shrink-0 rounded bg-[#FFF0F6] px-1 py-0.2 text-[8px] font-extrabold text-[#9F1239]">
                        {sf.opacity}%
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => targetLayer && engine.reorderSmartFilter(targetLayer.id, sf.id, 'up')}
                        title="Move filter earlier"
                        className="rounded p-0.5 hover:bg-[#FFD23F] disabled:opacity-35"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === filters.length - 1}
                        onClick={() => targetLayer && engine.reorderSmartFilter(targetLayer.id, sf.id, 'down')}
                        title="Move filter later"
                        className="rounded p-0.5 hover:bg-[#FFD23F] disabled:opacity-35"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => targetLayer && engine.removeSmartFilter(targetLayer.id, sf.id)}
                        title="Remove Smart Filter"
                        className="rounded p-0.5 text-[#FF5470] hover:bg-[#FFF0F6]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Expanded Filter Controls: Params + Opacity + Blend Mode + Filter Mask */}
                  {isOpen && targetLayer && (
                    <div className="mt-2 space-y-2 border-t border-[#3B1F16]/15 pt-2 text-[10px]">
                      <p className="font-semibold text-[#6B4436]">{meta.description}</p>

                      {/* Filter-specific parameter controls */}
                      {meta.paramSpecs.map((spec) => {
                        const rawVal = sf.params[spec.key];
                        if (spec.type === 'range') {
                          const numVal =
                            typeof rawVal === 'number'
                              ? rawVal
                              : Number(meta.defaultParams[spec.key] ?? spec.min ?? 0);
                          return (
                            <div key={spec.key}>
                              <label className="font-bold">
                                {spec.label}: {Number.isInteger(spec.step ?? 1) ? Math.round(numVal) : numVal.toFixed(2)}
                                {spec.unit ?? ''}
                              </label>
                              <input
                                type="range"
                                min={spec.min ?? 0}
                                max={spec.max ?? 100}
                                step={spec.step ?? 1}
                                value={numVal}
                                onChange={(e) =>
                                  engine.updateSmartFilter(
                                    targetLayer.id,
                                    sf.id,
                                    { params: { ...sf.params, [spec.key]: Number(e.target.value) } },
                                    false
                                  )
                                }
                                onPointerUp={() =>
                                  engine.updateSmartFilter(
                                    targetLayer.id,
                                    sf.id,
                                    { params: { ...sf.params, [spec.key]: numVal } },
                                    true,
                                    `Adjusted ${meta.shortLabel}`
                                  )
                                }
                                className="pig-slider"
                              />
                            </div>
                          );
                        }
                        if (spec.type === 'select' && spec.options) {
                          const strVal =
                            typeof rawVal === 'string' ? rawVal : String(meta.defaultParams[spec.key] ?? '');
                          return (
                            <div key={spec.key} className="flex items-center gap-1.5">
                              <span className="shrink-0 font-bold">{spec.label}:</span>
                              <select
                                value={strVal}
                                onChange={(e) =>
                                  engine.updateSmartFilter(
                                    targetLayer.id,
                                    sf.id,
                                    { params: { ...sf.params, [spec.key]: e.target.value } },
                                    true
                                  )
                                }
                                className="comic-input min-w-0 flex-1 py-0.5 text-[10px] font-bold"
                              >
                                {spec.options.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        }
                        if (spec.type === 'boolean') {
                          const boolVal =
                            typeof rawVal === 'boolean' ? rawVal : Boolean(meta.defaultParams[spec.key]);
                          return (
                            <label key={spec.key} className="flex items-center gap-1.5 font-bold">
                              <input
                                type="checkbox"
                                checked={boolVal}
                                onChange={(e) =>
                                  engine.updateSmartFilter(
                                    targetLayer.id,
                                    sf.id,
                                    { params: { ...sf.params, [spec.key]: e.target.checked } },
                                    true
                                  )
                                }
                                className="accent-[#FF5470]"
                              />
                              {spec.label}
                            </label>
                          );
                        }
                        return null;
                      })}

                      {/* Filter Blending (Opacity + All 27 Blend Modes) */}
                      <div className="space-y-1.5 rounded-lg border border-[#3B1F16]/20 bg-[#FFF9F2] p-1.5">
                        <div>
                          <label className="font-bold">Filter Strength (Opacity): {sf.opacity}%</label>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={sf.opacity}
                            onChange={(e) =>
                              engine.updateSmartFilter(
                                targetLayer.id,
                                sf.id,
                                { opacity: Number(e.target.value) },
                                false
                              )
                            }
                            onPointerUp={() =>
                              engine.updateSmartFilter(targetLayer.id, sf.id, { opacity: sf.opacity }, true)
                            }
                            className="pig-slider"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="shrink-0 font-bold">Blend:</span>
                          <select
                            value={sf.blendMode}
                            onChange={(e) =>
                              engine.updateSmartFilter(
                                targetLayer.id,
                                sf.id,
                                { blendMode: e.target.value as BlendMode27 },
                                true
                              )
                            }
                            className="comic-input min-w-0 flex-1 py-0.5 text-[10px] font-bold"
                          >
                            {BLEND_MODE_META.map((b) => (
                              <option key={b.value} value={b.value}>
                                {b.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Smart Filter Mask (Spotlight / Edge / Linear Gradient) */}
                      <div className="space-y-1.5 rounded-lg border border-[#3B1F16]/20 bg-[#F3E8FF]/60 p-1.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="flex items-center gap-1 font-extrabold text-[#3B1F16]">
                            <SlidersHorizontal className="h-3 w-3 text-[#7C3AED]" /> Filter Mask
                          </span>
                          <select
                            value={mask.enabled ? mask.shape : 'none'}
                            onChange={(e) => {
                              const nextShape = e.target.value as SmartFilterMaskShape;
                              engine.updateSmartFilter(
                                targetLayer.id,
                                sf.id,
                                {
                                  mask: {
                                    ...mask,
                                    enabled: nextShape !== 'none',
                                    shape: nextShape,
                                  },
                                },
                                true
                              );
                            }}
                            className="comic-input min-w-0 max-w-[165px] py-0.5 text-[9px] font-bold"
                          >
                            {SMART_FILTER_MASK_SHAPES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        {mask.enabled && mask.shape !== 'none' && (
                          <div className="space-y-1">
                            <div>
                              <label className="font-bold">Mask Softness (Feather): {mask.feather}%</label>
                              <input
                                type="range"
                                min={5}
                                max={100}
                                value={mask.feather}
                                onChange={(e) =>
                                  engine.updateSmartFilter(
                                    targetLayer.id,
                                    sf.id,
                                    { mask: { ...mask, feather: Number(e.target.value) } },
                                    false
                                  )
                                }
                                className="pig-slider"
                              />
                            </div>
                            {(mask.shape === 'radial-center' || mask.shape === 'radial-edge') && (
                              <div>
                                <label className="font-bold">Spotlight Radius: {Math.round((mask.radius ?? 0.45) * 100)}%</label>
                                <input
                                  type="range"
                                  min={10}
                                  max={90}
                                  value={Math.round((mask.radius ?? 0.45) * 100)}
                                  onChange={(e) =>
                                    engine.updateSmartFilter(
                                      targetLayer.id,
                                      sf.id,
                                      { mask: { ...mask, radius: Number(e.target.value) / 100 } },
                                      false
                                    )
                                  }
                                  className="pig-slider"
                                />
                              </div>
                            )}
                            <label className="flex items-center gap-1.5 font-bold">
                              <input
                                type="checkbox"
                                checked={mask.inverted}
                                onChange={(e) =>
                                  engine.updateSmartFilter(
                                    targetLayer.id,
                                    sf.id,
                                    { mask: { ...mask, inverted: e.target.checked } },
                                    true
                                  )
                                }
                                className="accent-[#7C3AED]"
                              />
                              Flip Mask (Invert)
                            </label>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Preview Smart Filter Gallery */}
      <div className="space-y-1.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <p className="font-display text-xs font-extrabold text-[#3B1F16]">
            Smart Filter Gallery (Instant Previews)
          </p>
        </div>

        {/* Category Pills */}
        <div className="flex flex-wrap gap-1">
          {(['All', 'Blur', 'Sharpen', 'Noise', 'Stylize', 'Distort'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              data-filter-category={cat}
              onClick={() => setCategory(cat)}
              className={`rounded-full border border-[#3B1F16] px-2 py-0.5 text-[9px] font-extrabold ${
                category === cat ? 'bg-[#FFD23F] text-[#3B1F16]' : 'bg-white text-[#5C3629]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Visual Thumbnail Grid */}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {visibleGallery.map((meta) => {
            const thumbUrl = thumbs[meta.kind];
            return (
              <button
                key={meta.kind}
                type="button"
                data-add-smart-filter={meta.kind}
                disabled={!targetLayer}
                title={`${meta.label} — ${meta.description}`}
                onClick={() => handleAttach(meta.kind)}
                className="group flex min-w-0 flex-col overflow-hidden rounded-xl border-2 border-[#3B1F16] bg-white text-left transition-transform hover:-translate-y-0.5 hover:bg-[#FFF8D6] disabled:opacity-50"
              >
                <div className="checkerboard-bg flex h-12 w-full items-center justify-center overflow-hidden border-b border-[#3B1F16]/30">
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt={meta.label}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-[9px] font-extrabold text-[#6B4436]">{meta.category}</span>
                  )}
                </div>
                <div className="min-w-0 p-1.5">
                  <p className="truncate text-[10px] font-extrabold leading-tight text-[#3B1F16]">
                    {meta.shortLabel}
                  </p>
                  <p className="truncate text-[8px] font-semibold text-[#6B4436]">
                    {meta.label.split(' (')[0]}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
