import React, { useMemo } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  CheckCircle2,
  Italic,
  Sparkles,
  Spline,
  Type,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  flattenLayerIdsBottomToTop,
  type StudioLayerNode,
  type TextLayerPayload,
  type TextWarpStyle,
} from '@/lib/studio/types';
import {
  BUILTIN_STUDIO_FONTS,
  computeWcagContrast,
  suggestAccessibleTextColor,
  TEXT_WARP_OPTIONS,
} from '@/lib/studio/vector/textRenderer';

interface TextInspectorProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const TextInspector: React.FC<TextInspectorProps> = ({ engine, snap }) => {
  const activeLayer = engine.getActiveLayer();
  const textLayer = activeLayer?.kind === 'text' && activeLayer.text ? activeLayer : null;
  const t = textLayer?.text ?? null;

  const vectorLayers: StudioLayerNode[] = flattenLayerIdsBottomToTop(snap.doc)
    .map((id) => snap.doc.layersById[id])
    .filter((l): l is StudioLayerNode => Boolean(l && l.kind === 'vector'));

  const patchText = (patch: Partial<TextLayerPayload>, recordHistory = false, label = 'Edited Text') => {
    if (!textLayer || !t) return;
    engine.updateLayer(textLayer.id, { text: { ...t, ...patch } }, recordHistory, label);
  };

  // Sample backdrop color behind the active Text layer for live WCAG AA/AAA readability badge
  const backdropHex = useMemo(() => {
    if (!textLayer) return '#FFFFFF';
    return engine.sampleTextBackdropColor(textLayer.id);
    // Re-sample when layer transform, fill color, doc background, or document version changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    engine,
    textLayer?.id,
    textLayer?.transform.x,
    textLayer?.transform.y,
    snap.doc.backgroundColor,
    snap.version,
  ]);

  const wcag = useMemo(() => {
    if (!t) return null;
    const isLarge = t.fontSize >= 24 || (t.fontSize >= 19 && (t.fontWeight ?? 800) >= 700);
    return computeWcagContrast(t.fillColor, backdropHex, isLarge);
  }, [t, backdropHex]);

  const handleFontUpload = async (file: File) => {
    const buf = await file.arrayBuffer();
    await engine.uploadCustomFontBuffer(buf, file.name);
  };

  return (
    <div data-text-inspector className="max-h-[580px] space-y-3 overflow-y-auto pr-0.5 text-xs">
      {/* Header + Add Text CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-3">
        <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
          <Type className="h-4 w-4 text-[#FF5470]" /> Pro Typography
        </p>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => engine.addTextLayerAt(snap.doc.width / 2, snap.doc.height * 0.25)}
            data-add-text-layer
            className="rounded-lg border-2 border-[#3B1F16] bg-[#FFD23F] px-2 py-0.5 text-[10px] font-extrabold"
          >
            + Add Text
          </button>
          <button
            type="button"
            onClick={() => engine.selectTool('type')}
            className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-extrabold ${
              snap.activeTool === 'type' ? 'bg-[#FF5470] text-white' : 'bg-white'
            }`}
          >
            Type Tool (T)
          </button>
        </div>
      </div>

      {textLayer && t ? (
        <>
          {/* Live WCAG AA / AAA Readability Contrast Badge */}
          {wcag && (
            <div
              data-wcag-badge
              data-wcag-grade={wcag.grade}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#3B1F16] p-2.5 ${
                wcag.grade === 'AAA' || wcag.grade === 'AA'
                  ? 'bg-[#DCFCE7]'
                  : wcag.grade === 'AA Large'
                    ? 'bg-[#FFF8D6]'
                    : 'bg-[#FFE4E6]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                {wcag.grade === 'Fail' ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#BE123C]" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                )}
                <div className="min-w-0">
                  <p className="font-display text-[11px] font-extrabold text-[#3B1F16]">
                    Readability: {wcag.ratioLabel} • WCAG {wcag.grade}
                  </p>
                  <p className="truncate text-[10px] font-semibold text-[#5C3629]">
                    {wcag.friendlySummary}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-[#3B1F16] text-[10px] font-extrabold"
                  style={{ backgroundColor: backdropHex, color: t.fillColor }}
                  title={`Text ${t.fillColor} over sampled backdrop ${backdropHex}`}
                >
                  Aa
                </span>
                {wcag.grade !== 'AAA' && (
                  <button
                    type="button"
                    data-wcag-autofix
                    onClick={() =>
                      patchText(
                        { fillColor: suggestAccessibleTextColor(backdropHex) },
                        true,
                        'Auto-Fixed Text Contrast'
                      )
                    }
                    className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                  >
                    Auto-Fix
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Multiline Text Editor + Inline Canvas Edit button */}
          <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
            <div className="flex items-center justify-between gap-2">
              <label className="font-display text-xs font-extrabold text-[#3B1F16]">
                Text Content (Multiline)
              </label>
              <button
                type="button"
                onClick={() => engine.startInlineTextEdit(textLayer.id)}
                className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
              >
                Edit on Canvas
              </button>
            </div>
            <textarea
              rows={2}
              value={t.text}
              data-text-content-input
              onChange={(e) => patchText({ text: e.target.value })}
              className="comic-input w-full min-w-0 py-1 text-xs"
              placeholder="Type multiline text..."
            />

            {/* Font Family + Custom .ttf/.otf/.woff Upload */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <label className="text-[10px] font-extrabold text-[#3B1F16]">Font Family</label>
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]">
                  <Upload className="h-3 w-3" /> Upload .ttf/.otf/.woff
                  <input
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFontUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <select
                value={t.customFontName || t.fontFamily}
                onChange={(e) =>
                  patchText(
                    {
                      fontFamily: e.target.value,
                      customFontName: snap.customFontFamilies.includes(e.target.value)
                        ? e.target.value
                        : undefined,
                    },
                    true,
                    `Font: ${e.target.value}`
                  )
                }
                className="comic-input w-full py-1 text-xs"
              >
                {snap.customFontFamilies.length > 0 && (
                  <optgroup label="Uploaded Custom Fonts">
                    {snap.customFontFamilies.map((fam) => (
                      <option key={fam} value={fam}>
                        {fam} (Custom)
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Studio Fonts">
                  {BUILTIN_STUDIO_FONTS.map((f) => (
                    <option key={f.family} value={f.family}>
                      {f.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            {/* Style Row: Bold, Italic, Paragraph Align */}
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() =>
                    patchText(
                      { fontWeight: (t.fontWeight ?? 800) >= 700 ? 400 : 800 },
                      true,
                      'Toggled Bold'
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] px-2 py-1 text-[10px] font-extrabold ${
                    (t.fontWeight ?? 800) >= 700 ? 'bg-[#FFD23F]' : 'bg-white'
                  }`}
                  title="Toggle Bold"
                >
                  <Bold className="h-3 w-3" /> Bold
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patchText(
                      { fontStyle: t.fontStyle === 'italic' ? 'normal' : 'italic' },
                      true,
                      'Toggled Italic'
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] px-2 py-1 text-[10px] font-extrabold ${
                    t.fontStyle === 'italic' ? 'bg-[#FFD23F]' : 'bg-white'
                  }`}
                  title="Toggle Italic"
                >
                  <Italic className="h-3 w-3" /> Italic
                </button>
              </div>
              <div className="flex gap-1">
                {(
                  [
                    ['left', AlignLeft],
                    ['center', AlignCenter],
                    ['right', AlignRight],
                  ] as const
                ).map(([al, Icon]) => (
                  <button
                    key={al}
                    type="button"
                    onClick={() => patchText({ align: al }, true, `Align ${al}`)}
                    className={`rounded-lg border border-[#3B1F16] p-1 ${
                      (t.align ?? 'center') === al ? 'bg-[#FF85B3]' : 'bg-white'
                    }`}
                    aria-label={`Align ${al}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>
            </div>

            {/* Size, Tracking (Letter Spacing), Leading (Line Height) */}
            <div className="space-y-1.5">
              <div>
                <label className="text-[10px] font-bold">Font Size: {t.fontSize}px</label>
                <input
                  type="range"
                  min={14}
                  max={240}
                  value={t.fontSize}
                  onChange={(e) => patchText({ fontSize: Number(e.target.value) })}
                  className="pig-slider"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold">
                    Tracking: {t.letterSpacing ?? 0}px
                  </label>
                  <input
                    type="range"
                    min={-8}
                    max={40}
                    value={t.letterSpacing ?? 0}
                    onChange={(e) => patchText({ letterSpacing: Number(e.target.value) })}
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold">
                    Line Height: {(t.lineHeight ?? 1.18).toFixed(2)}×
                  </label>
                  <input
                    type="range"
                    min={80}
                    max={240}
                    value={Math.round((t.lineHeight ?? 1.18) * 100)}
                    onChange={(e) => patchText({ lineHeight: Number(e.target.value) / 100 })}
                    className="pig-slider"
                  />
                </div>
              </div>
            </div>

            {/* Fill, Outline & Drop Shadow */}
            <div className="space-y-1.5 rounded-xl border border-[#3B1F16]/25 bg-white p-2">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  Fill
                  <input
                    type="color"
                    value={t.fillColor}
                    onChange={(e) => patchText({ fillColor: e.target.value })}
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  Outline
                  <input
                    type="color"
                    value={t.strokeColor}
                    onChange={(e) => patchText({ strokeColor: e.target.value })}
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  <input
                    type="checkbox"
                    checked={Boolean(t.shadow?.enabled)}
                    onChange={(e) =>
                      patchText(
                        {
                          shadow: {
                            enabled: e.target.checked,
                            color: t.shadow?.color ?? '#3B1F16',
                            offsetX: t.shadow?.offsetX ?? 4,
                            offsetY: t.shadow?.offsetY ?? 6,
                            blur: t.shadow?.blur ?? 8,
                          },
                        },
                        true,
                        'Toggled Text Shadow'
                      )
                    }
                    className="accent-[#FF5470]"
                  />
                  Drop Shadow
                </label>
              </div>
              <div>
                <label className="text-[10px] font-bold">Outline Thickness: {t.strokeWidth}px</label>
                <input
                  type="range"
                  min={0}
                  max={28}
                  value={t.strokeWidth}
                  onChange={(e) => patchText({ strokeWidth: Number(e.target.value) })}
                  className="pig-slider"
                />
              </div>
              {t.shadow?.enabled && (
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  <label className="flex items-center gap-1 text-[9px] font-bold">
                    Color
                    <input
                      type="color"
                      value={t.shadow.color}
                      onChange={(e) =>
                        patchText({ shadow: { ...t.shadow!, color: e.target.value } })
                      }
                    />
                  </label>
                  <label className="text-[9px] font-bold">
                    Dist: {t.shadow.offsetY}px
                    <input
                      type="range"
                      min={0}
                      max={30}
                      value={t.shadow.offsetY}
                      onChange={(e) =>
                        patchText({
                          shadow: {
                            ...t.shadow!,
                            offsetX: Math.round(Number(e.target.value) * 0.7),
                            offsetY: Number(e.target.value),
                          },
                        })
                      }
                      className="pig-slider"
                    />
                  </label>
                  <label className="text-[9px] font-bold">
                    Blur: {t.shadow.blur}px
                    <input
                      type="range"
                      min={0}
                      max={32}
                      value={t.shadow.blur}
                      onChange={(e) =>
                        patchText({ shadow: { ...t.shadow!, blur: Number(e.target.value) } })
                      }
                      className="pig-slider"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Text Warp (8 Styles) */}
          <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
            <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
              <Sparkles className="h-3.5 w-3.5 text-[#FF5470]" /> Text Warp Styles
            </p>
            <div className="grid grid-cols-3 gap-1">
              {TEXT_WARP_OPTIONS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  data-text-warp={w.id}
                  onClick={() => {
                    const nextText: TextLayerPayload = {
                      ...t,
                      warpStyle: w.id as TextWarpStyle,
                      warpBend: w.id === 'none' ? 0 : t.warpBend && Math.abs(t.warpBend) > 5 ? t.warpBend : 45,
                    };
                    if (w.id !== 'none') delete nextText.pathLayerId;
                    engine.updateLayer(textLayer.id, { text: nextText }, true, `Text Warp: ${w.label}`);
                  }}
                  title={w.hint}
                  className={`rounded-lg border border-[#3B1F16] px-1.5 py-1 text-[10px] font-extrabold ${
                    (t.warpStyle ?? 'none') === w.id ? 'bg-[#FFD23F]' : 'bg-white hover:bg-[#FFF8D6]'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
            {(t.warpStyle ?? 'none') !== 'none' && (
              <div>
                <label className="text-[10px] font-bold">Bend Amount: {t.warpBend ?? 45}%</label>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={t.warpBend ?? 45}
                  onChange={(e) => patchText({ warpBend: Number(e.target.value) })}
                  className="pig-slider"
                />
              </div>
            )}
          </div>

          {/* Text-on-Path & Convert to Outlines */}
          <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#E0F2FE] p-3">
            <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
              <Spline className="h-3.5 w-3.5 text-[#FF5470]" /> Text-on-Path &amp; Vector Outlines
            </p>
            <select
              value={t.pathLayerId ?? ''}
              data-text-on-path-select
              onChange={(e) =>
                patchText(
                  {
                    pathLayerId: e.target.value || undefined,
                    warpStyle: e.target.value ? 'none' : t.warpStyle,
                  },
                  true,
                  e.target.value ? 'Attached Text to Path' : 'Detached Text from Path'
                )
              }
              className="comic-input w-full py-1 text-[10px]"
            >
              <option value="">Free Text (No Attached Path)</option>
              {vectorLayers.map((vl) => (
                <option key={vl.id} value={vl.id}>
                  Follow Path: {vl.name}
                </option>
              ))}
            </select>
            {t.pathLayerId && (
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <label className="text-[10px] font-bold">Path Offset: {t.pathOffset ?? 0}%</label>
                  <input
                    type="range"
                    min={0}
                    max={90}
                    value={t.pathOffset ?? 0}
                    onChange={(e) => patchText({ pathOffset: Number(e.target.value) })}
                    className="pig-slider"
                  />
                </div>
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  <input
                    type="checkbox"
                    checked={Boolean(t.pathFlip)}
                    onChange={(e) => patchText({ pathFlip: e.target.checked }, true)}
                    className="accent-[#FF5470]"
                  />
                  Flip
                </label>
              </div>
            )}

            <button
              type="button"
              data-convert-text-outlines
              onClick={() => engine.convertActiveTextToOutlines()}
              className="comic-btn comic-btn-yellow w-full py-1 text-[11px]"
            >
              Convert Text → Editable Vector Outlines
            </button>
          </div>
        </>
      ) : (
        <div className="rounded-2xl border-2 border-dashed border-[#3B1F16]/35 bg-[#FFF9F2] p-3 text-center text-[11px] font-bold text-[#5C3629]">
          Select a Text layer or click <span className="text-[#FF5470]">+ Add Text</span> to customize fonts, Text Warp, Text-on-Path &amp; live WCAG readability!
        </div>
      )}
    </div>
  );
};
