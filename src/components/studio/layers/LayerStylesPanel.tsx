import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  ClipboardPaste,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  createDefaultBevelEmboss,
  createDefaultColorOverlay,
  createDefaultDropShadow,
  createDefaultGradientOverlay,
  createDefaultInnerGlow,
  createDefaultInnerShadow,
  createDefaultOuterGlow,
  createDefaultPatternOverlay,
  createDefaultStroke,
  getActiveLayerStyleBadges,
  LAYER_STYLE_PRESETS,
  PATTERN_OVERLAY_PRESETS,
} from '@/lib/studio/compositor/layerStyleShaders';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  BLEND_MODE_META,
  type BlendMode27,
  type LayerStylesConfig,
  type StudioLayerNode,
} from '@/lib/studio/types';

interface LayerStylesPanelProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
  layer: StudioLayerNode;
}

type StyleKey =
  | 'dropShadow'
  | 'innerShadow'
  | 'outerGlow'
  | 'innerGlow'
  | 'stroke'
  | 'bevelEmboss'
  | 'colorOverlay'
  | 'gradientOverlay'
  | 'patternOverlay';

const STYLE_LABELS: ReadonlyArray<{ key: StyleKey; label: string; hint: string }> = [
  { key: 'dropShadow', label: 'Drop Shadow', hint: 'Soft shadow behind layer' },
  { key: 'stroke', label: 'Outline (Stroke)', hint: 'Outside, Center, or Inside border' },
  { key: 'outerGlow', label: 'Outer Glow', hint: 'Neon aura outside edges' },
  { key: 'innerGlow', label: 'Inner Glow', hint: 'Glowing edge or center core' },
  { key: 'innerShadow', label: 'Inner Shadow', hint: 'Cut-out inset shadow' },
  { key: 'bevelEmboss', label: '3D Edge (Bevel & Emboss)', hint: 'Raised pillow or embossed rim' },
  { key: 'colorOverlay', label: 'Color Tint (Color Overlay)', hint: 'Solid tint clipped to shape' },
  { key: 'gradientOverlay', label: 'Gradient Sheen', hint: 'Linear or radial color blend' },
  { key: 'patternOverlay', label: 'Pattern Fill (Overlay)', hint: 'Polka dots, stripes, hatch & more' },
];

const FX_BLEND_OPTIONS = BLEND_MODE_META.filter((m) => m.value !== 'dissolve');

export const LayerStylesPanel: React.FC<LayerStylesPanelProps> = ({ engine, snap, layer }) => {
  const [expandedPanel, setExpandedPanel] = useState(true);
  const [openStyle, setOpenStyle] = useState<StyleKey | null>('dropShadow');

  const styles = layer.styles;
  const activeBadges = getActiveLayerStyleBadges(styles);

  const patchStyles = (next: LayerStylesConfig, record = false, label?: string) => {
    engine.updateLayerStyles(layer.id, next, record, label);
  };

  const toggleStyle = (key: StyleKey) => {
    const current = styles[key];
    const nextEnabled = !current?.enabled;
    let nextObj = current ? { ...current, enabled: nextEnabled } : undefined;
    if (!nextObj) {
      switch (key) {
        case 'dropShadow':
          nextObj = createDefaultDropShadow();
          break;
        case 'innerShadow':
          nextObj = createDefaultInnerShadow();
          break;
        case 'outerGlow':
          nextObj = createDefaultOuterGlow();
          break;
        case 'innerGlow':
          nextObj = createDefaultInnerGlow();
          break;
        case 'stroke':
          nextObj = createDefaultStroke();
          break;
        case 'bevelEmboss':
          nextObj = createDefaultBevelEmboss();
          break;
        case 'colorOverlay':
          nextObj = createDefaultColorOverlay();
          break;
        case 'gradientOverlay':
          nextObj = createDefaultGradientOverlay();
          break;
        case 'patternOverlay':
          nextObj = createDefaultPatternOverlay();
          break;
      }
    }
    const next: LayerStylesConfig = {
      ...styles,
      enabled: nextEnabled ? true : styles.enabled,
      [key]: nextObj,
    };
    patchStyles(next, true, `${nextEnabled ? 'Enabled' : 'Disabled'} ${key} fx`);
    if (nextEnabled) setOpenStyle(key);
  };

  const renderBlendSelect = (val: BlendMode27, onChange: (m: BlendMode27) => void) => (
    <select
      value={val}
      onChange={(e) => onChange(e.target.value as BlendMode27)}
      className="comic-input min-w-0 flex-1 py-0.5 text-[10px]"
    >
      {FX_BLEND_OPTIONS.map((b) => (
        <option key={b.value} value={b.value}>
          {b.label}
        </option>
      ))}
    </select>
  );

  return (
    <div
      data-layer-styles-panel
      className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5 text-xs"
    >
      {/* Header + Copy / Paste / Clear */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => setExpandedPanel((v) => !v)}
          className="flex items-center gap-1 font-display text-xs font-extrabold text-[#3B1F16]"
        >
          {expandedPanel ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <Sparkles className="h-3.5 w-3.5 text-[#FF5470]" />
          <span>Layer Effects (fx)</span>
          {activeBadges.length > 0 && (
            <span className="rounded-full border border-[#3B1F16] bg-[#FFD23F] px-1.5 text-[9px]">
              {activeBadges.length} ON
            </span>
          )}
        </button>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() =>
              patchStyles({ ...styles, enabled: !styles.enabled }, true, 'Toggled Layer Effects')
            }
            className={`rounded-md border border-[#3B1F16] px-1.5 py-0.5 text-[10px] font-extrabold ${
              styles.enabled ? 'bg-[#57CC99] text-[#3B1F16]' : 'bg-white text-[#6B4436]'
            }`}
            title="Master switch for all effects on this layer"
          >
            {styles.enabled ? 'fx ON' : 'fx OFF'}
          </button>
          <button
            type="button"
            onClick={() => engine.copyLayerStyle(layer.id)}
            className="rounded-md border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
            title="Copy all Layer Effects from this layer"
            data-fx-copy
          >
            <ClipboardCopy className="inline h-3 w-3" /> Copy
          </button>
          <button
            type="button"
            onClick={() => engine.pasteLayerStyle(layer.id)}
            disabled={!snap.hasCopiedStyle}
            className="rounded-md border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F] disabled:opacity-45"
            title="Paste copied Layer Effects onto this layer"
            data-fx-paste
          >
            <ClipboardPaste className="inline h-3 w-3" /> Paste
          </button>
          <button
            type="button"
            onClick={() => engine.clearLayerStyles(layer.id)}
            className="rounded-md border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-[#FF5470] hover:bg-[#FFF0F6]"
            title="Clear all Layer Effects"
            data-fx-clear
          >
            <Trash2 className="inline h-3 w-3" />
          </button>
        </div>
      </div>

      {expandedPanel && (
        <>
          {/* One-Click Plain-English Preset Chips */}
          <div className="space-y-1">
            <span className="text-[10px] font-extrabold text-[#6B4436]">Quick Style Presets:</span>
            <div className="flex flex-wrap gap-1">
              {LAYER_STYLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-fx-preset={preset.id}
                  onClick={() => engine.applyLayerStylePreset(layer.id, preset.id)}
                  title={preset.hint}
                  className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* All 9 Live Layer Styles Accordion */}
          <div className="space-y-1">
            {STYLE_LABELS.map(({ key, label, hint }) => {
              const cfg = styles[key];
              const isOn = Boolean(styles.enabled && cfg?.enabled);
              const isOpen = openStyle === key;
              return (
                <div
                  key={key}
                  data-fx-item={key}
                  className="rounded-lg border border-[#3B1F16]/40 bg-white"
                >
                  <div className="flex items-center justify-between gap-1 px-2 py-1">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={isOn}
                        onChange={() => toggleStyle(key)}
                        className="accent-[#FF5470]"
                      />
                      <span className="truncate text-[11px] font-extrabold text-[#3B1F16]">
                        {label}
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        if (!cfg) toggleStyle(key);
                        setOpenStyle(isOpen ? null : key);
                      }}
                      className="rounded px-1 py-0.5 text-[10px] font-bold text-[#6B4436] hover:bg-[#FFF9F2]"
                      title={hint}
                    >
                      {isOpen ? 'Hide' : 'Edit'}
                    </button>
                  </div>

                  {isOpen && cfg && (
                    <div className="space-y-1.5 border-t border-[#3B1F16]/15 bg-[#FFF9F2] p-2 text-[10px]">
                      {/* DROP SHADOW */}
                      {key === 'dropShadow' && styles.dropShadow && (() => {
                        const ds = styles.dropShadow;
                        const upd = (p: Partial<typeof ds>) =>
                          patchStyles({ ...styles, enabled: true, dropShadow: { ...ds, ...p } });
                        return (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="flex items-center gap-1 font-bold">
                                Color
                                <input type="color" value={ds.color} onChange={(e) => upd({ color: e.target.value })} />
                              </label>
                              {renderBlendSelect(ds.blendMode, (m) => upd({ blendMode: m }))}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <label className="font-bold">Opacity: {ds.opacity}%</label>
                                <input type="range" min={0} max={100} value={ds.opacity} onChange={(e) => upd({ opacity: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Angle: {ds.angle}°</label>
                                <input type="range" min={-180} max={180} value={ds.angle} onChange={(e) => upd({ angle: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Distance: {ds.distance}px</label>
                                <input type="range" min={0} max={60} value={ds.distance} onChange={(e) => upd({ distance: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Softness (Blur): {ds.blur}px</label>
                                <input type="range" min={0} max={48} value={ds.blur} onChange={(e) => upd({ blur: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div className="col-span-2">
                                <label className="font-bold">Spread: {ds.spread}%</label>
                                <input type="range" min={0} max={100} value={ds.spread} onChange={(e) => upd({ spread: Number(e.target.value) })} className="pig-slider" />
                              </div>
                            </div>
                          </>
                        );
                      })()}

                      {/* STROKE */}
                      {key === 'stroke' && styles.stroke && (() => {
                        const st = styles.stroke;
                        const upd = (p: Partial<typeof st>) =>
                          patchStyles({ ...styles, enabled: true, stroke: { ...st, ...p } });
                        return (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="flex items-center gap-1 font-bold">
                                Color
                                <input type="color" value={st.color} onChange={(e) => upd({ color: e.target.value })} />
                              </label>
                              <div className="flex gap-1">
                                {(['outside', 'center', 'inside'] as const).map((pos) => (
                                  <button
                                    key={pos}
                                    type="button"
                                    onClick={() => upd({ position: pos })}
                                    className={`rounded border border-[#3B1F16] px-1.5 py-0.5 text-[9px] font-extrabold capitalize ${
                                      st.position === pos ? 'bg-[#FFD23F]' : 'bg-white'
                                    }`}
                                  >
                                    {pos}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <label className="font-bold">Thickness: {st.size}px</label>
                                <input type="range" min={1} max={36} value={st.size} onChange={(e) => upd({ size: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Opacity: {st.opacity}%</label>
                                <input type="range" min={0} max={100} value={st.opacity} onChange={(e) => upd({ opacity: Number(e.target.value) })} className="pig-slider" />
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold">Blend:</span>
                              {renderBlendSelect(st.blendMode, (m) => upd({ blendMode: m }))}
                            </div>
                          </>
                        );
                      })()}

                      {/* OUTER GLOW */}
                      {key === 'outerGlow' && styles.outerGlow && (() => {
                        const og = styles.outerGlow;
                        const upd = (p: Partial<typeof og>) =>
                          patchStyles({ ...styles, enabled: true, outerGlow: { ...og, ...p } });
                        return (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="flex items-center gap-1 font-bold">
                                Color
                                <input type="color" value={og.color} onChange={(e) => upd({ color: e.target.value })} />
                              </label>
                              {renderBlendSelect(og.blendMode, (m) => upd({ blendMode: m }))}
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              <div>
                                <label className="font-bold">Opacity: {og.opacity}%</label>
                                <input type="range" min={0} max={100} value={og.opacity} onChange={(e) => upd({ opacity: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Spread: {og.spread}%</label>
                                <input type="range" min={0} max={100} value={og.spread} onChange={(e) => upd({ spread: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Size: {og.blur}px</label>
                                <input type="range" min={1} max={48} value={og.blur} onChange={(e) => upd({ blur: Number(e.target.value) })} className="pig-slider" />
                              </div>
                            </div>
                          </>
                        );
                      })()}

                      {/* INNER GLOW */}
                      {key === 'innerGlow' && styles.innerGlow && (() => {
                        const ig = styles.innerGlow;
                        const upd = (p: Partial<typeof ig>) =>
                          patchStyles({ ...styles, enabled: true, innerGlow: { ...ig, ...p } });
                        return (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="flex items-center gap-1 font-bold">
                                Color
                                <input type="color" value={ig.color} onChange={(e) => upd({ color: e.target.value })} />
                              </label>
                              <div className="flex gap-1">
                                {(['edge', 'center'] as const).map((src) => (
                                  <button
                                    key={src}
                                    type="button"
                                    onClick={() => upd({ source: src })}
                                    className={`rounded border border-[#3B1F16] px-1.5 py-0.5 text-[9px] font-extrabold capitalize ${
                                      ig.source === src ? 'bg-[#FFD23F]' : 'bg-white'
                                    }`}
                                  >
                                    {src}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              <div>
                                <label className="font-bold">Opacity: {ig.opacity}%</label>
                                <input type="range" min={0} max={100} value={ig.opacity} onChange={(e) => upd({ opacity: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Choke: {ig.choke}%</label>
                                <input type="range" min={0} max={100} value={ig.choke} onChange={(e) => upd({ choke: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Size: {ig.blur}px</label>
                                <input type="range" min={1} max={48} value={ig.blur} onChange={(e) => upd({ blur: Number(e.target.value) })} className="pig-slider" />
                              </div>
                            </div>
                          </>
                        );
                      })()}

                      {/* INNER SHADOW */}
                      {key === 'innerShadow' && styles.innerShadow && (() => {
                        const is = styles.innerShadow;
                        const upd = (p: Partial<typeof is>) =>
                          patchStyles({ ...styles, enabled: true, innerShadow: { ...is, ...p } });
                        return (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="flex items-center gap-1 font-bold">
                                Color
                                <input type="color" value={is.color} onChange={(e) => upd({ color: e.target.value })} />
                              </label>
                              {renderBlendSelect(is.blendMode, (m) => upd({ blendMode: m }))}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <label className="font-bold">Opacity: {is.opacity}%</label>
                                <input type="range" min={0} max={100} value={is.opacity} onChange={(e) => upd({ opacity: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Angle: {is.angle}°</label>
                                <input type="range" min={-180} max={180} value={is.angle} onChange={(e) => upd({ angle: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Distance: {is.distance}px</label>
                                <input type="range" min={0} max={40} value={is.distance} onChange={(e) => upd({ distance: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Blur: {is.blur}px</label>
                                <input type="range" min={1} max={36} value={is.blur} onChange={(e) => upd({ blur: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div className="col-span-2">
                                <label className="font-bold">Choke: {is.choke}%</label>
                                <input type="range" min={0} max={100} value={is.choke} onChange={(e) => upd({ choke: Number(e.target.value) })} className="pig-slider" />
                              </div>
                            </div>
                          </>
                        );
                      })()}

                      {/* BEVEL & EMBOSS */}
                      {key === 'bevelEmboss' && styles.bevelEmboss && (() => {
                        const bv = styles.bevelEmboss;
                        const upd = (p: Partial<typeof bv>) =>
                          patchStyles({ ...styles, enabled: true, bevelEmboss: { ...bv, ...p } });
                        return (
                          <>
                            <div className="flex flex-wrap gap-1">
                              {(['inner', 'outer', 'emboss'] as const).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => upd({ style: st })}
                                  className={`rounded border border-[#3B1F16] px-1.5 py-0.5 text-[9px] font-extrabold capitalize ${
                                    bv.style === st ? 'bg-[#FFD23F]' : 'bg-white'
                                  }`}
                                >
                                  {st}
                                </button>
                              ))}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <label className="font-bold">Depth: {bv.depth}%</label>
                                <input type="range" min={10} max={300} value={bv.depth} onChange={(e) => upd({ depth: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Size: {bv.size}px</label>
                                <input type="range" min={1} max={24} value={bv.size} onChange={(e) => upd({ size: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Light Angle: {bv.angle}°</label>
                                <input type="range" min={-180} max={180} value={bv.angle} onChange={(e) => upd({ angle: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Highlight: {bv.highlightOpacity}%</label>
                                <input type="range" min={0} max={100} value={bv.highlightOpacity} onChange={(e) => upd({ highlightOpacity: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div className="col-span-2">
                                <label className="font-bold">Shadow: {bv.shadowOpacity}%</label>
                                <input type="range" min={0} max={100} value={bv.shadowOpacity} onChange={(e) => upd({ shadowOpacity: Number(e.target.value) })} className="pig-slider" />
                              </div>
                            </div>
                          </>
                        );
                      })()}

                      {/* COLOR OVERLAY */}
                      {key === 'colorOverlay' && styles.colorOverlay && (() => {
                        const co = styles.colorOverlay;
                        const upd = (p: Partial<typeof co>) =>
                          patchStyles({ ...styles, enabled: true, colorOverlay: { ...co, ...p } });
                        return (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="flex items-center gap-1 font-bold">
                                Color
                                <input type="color" value={co.color} onChange={(e) => upd({ color: e.target.value })} />
                              </label>
                              {renderBlendSelect(co.blendMode, (m) => upd({ blendMode: m }))}
                            </div>
                            <div>
                              <label className="font-bold">Opacity: {co.opacity}%</label>
                              <input type="range" min={0} max={100} value={co.opacity} onChange={(e) => upd({ opacity: Number(e.target.value) })} className="pig-slider" />
                            </div>
                          </>
                        );
                      })()}

                      {/* GRADIENT OVERLAY */}
                      {key === 'gradientOverlay' && styles.gradientOverlay && (() => {
                        const go = styles.gradientOverlay;
                        const c0 = go.stops[0]?.color ?? '#FF85B3';
                        const c1 = go.stops[go.stops.length - 1]?.color ?? '#FFD23F';
                        const upd = (p: Partial<typeof go>) =>
                          patchStyles({ ...styles, enabled: true, gradientOverlay: { ...go, ...p } });
                        return (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="flex items-center gap-1 font-bold">
                                Start
                                <input
                                  type="color"
                                  value={c0}
                                  onChange={(e) =>
                                    upd({ stops: [{ offset: 0, color: e.target.value, opacity: 1 }, { offset: 1, color: c1, opacity: 1 }] })
                                  }
                                />
                              </label>
                              <label className="flex items-center gap-1 font-bold">
                                End
                                <input
                                  type="color"
                                  value={c1}
                                  onChange={(e) =>
                                    upd({ stops: [{ offset: 0, color: c0, opacity: 1 }, { offset: 1, color: e.target.value, opacity: 1 }] })
                                  }
                                />
                              </label>
                              <div className="flex gap-1">
                                {(['linear', 'radial'] as const).map((tp) => (
                                  <button
                                    key={tp}
                                    type="button"
                                    onClick={() => upd({ type: tp })}
                                    className={`rounded border border-[#3B1F16] px-1.5 py-0.5 text-[9px] font-extrabold capitalize ${
                                      go.type === tp ? 'bg-[#FFD23F]' : 'bg-white'
                                    }`}
                                  >
                                    {tp}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <label className="font-bold">Angle: {go.angle}°</label>
                                <input type="range" min={0} max={360} value={go.angle} onChange={(e) => upd({ angle: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Opacity: {go.opacity}%</label>
                                <input type="range" min={0} max={100} value={go.opacity} onChange={(e) => upd({ opacity: Number(e.target.value) })} className="pig-slider" />
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold">Blend:</span>
                              {renderBlendSelect(go.blendMode, (m) => upd({ blendMode: m }))}
                            </div>
                          </>
                        );
                      })()}

                      {/* PATTERN OVERLAY */}
                      {key === 'patternOverlay' && styles.patternOverlay && (() => {
                        const po = styles.patternOverlay;
                        const upd = (p: Partial<typeof po>) =>
                          patchStyles({ ...styles, enabled: true, patternOverlay: { ...po, ...p } });
                        return (
                          <>
                            <div className="flex flex-wrap gap-1">
                              {PATTERN_OVERLAY_PRESETS.map((pat) => (
                                <button
                                  key={pat.id}
                                  type="button"
                                  onClick={() => upd({ patternId: pat.id })}
                                  className={`rounded border border-[#3B1F16] px-1.5 py-0.5 text-[9px] font-extrabold ${
                                    po.patternId === pat.id ? 'bg-[#FFD23F]' : 'bg-white'
                                  }`}
                                >
                                  {pat.label}
                                </button>
                              ))}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <label className="font-bold">Scale: {po.scale}%</label>
                                <input type="range" min={25} max={250} value={po.scale} onChange={(e) => upd({ scale: Number(e.target.value) })} className="pig-slider" />
                              </div>
                              <div>
                                <label className="font-bold">Opacity: {po.opacity}%</label>
                                <input type="range" min={0} max={100} value={po.opacity} onChange={(e) => upd({ opacity: Number(e.target.value) })} className="pig-slider" />
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold">Blend:</span>
                              {renderBlendSelect(po.blendMode, (m) => upd({ blendMode: m }))}
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
