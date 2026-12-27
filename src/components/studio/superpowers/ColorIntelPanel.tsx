import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Palette,
  Plus,
  RefreshCw,
  Repeat,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  CVD_PROFILES,
  formatPaletteCssVariables,
  formatPaletteHexList,
} from '@/lib/studio/superpowers/colorIntel';

interface ColorIntelPanelProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const ColorIntelPanel: React.FC<ColorIntelPanelProps> = ({ engine, snap }) => {
  const [swatchCount, setSwatchCount] = useState<number>(6);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [customSourceHex, setCustomSourceHex] = useState('#FF5470');
  const [customTargetHex, setCustomTargetHex] = useState('#38BDF8');

  // Auto-extract palette once when opening Colors tab if empty
  useEffect(() => {
    if (snap.extractedPalette.length === 0 && !snap.paletteBusy && snap.doc.rootOrder.length > 0) {
      void engine.extractPalette(swatchCount);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copyText = (text: string, id: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => undefined);
    }
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId((cur) => (cur === id ? null : cur));
    }, 1500);
  };

  // Live WCAG AA / AAA Contrast Audit across every visible Text layer
  const wcagAudits = useMemo(() => {
    return engine.auditAllTextContrast();
    // Re-evaluate whenever document version or active color swaps change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, snap.version, snap.doc.colorReplacements]);

  const lowContrastCount = wcagAudits.filter((a) => !a.wcag.aaNormal).length;
  const swapRules = snap.doc.colorReplacements ?? [];

  return (
    <div
      data-color-intel-panel
      className="max-h-[680px] space-y-3 overflow-y-auto pr-0.5 text-xs"
    >
      {/* 1. 1-Click Dominant Color Palette Extractor */}
      <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
            <Palette className="h-4 w-4 text-[#FF5470]" /> Color Palette Extractor
          </p>
          <div className="flex items-center gap-1">
            {[4, 6, 8].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => {
                  setSwatchCount(n);
                  void engine.extractPalette(n);
                }}
                className={`rounded-lg border border-[#3B1F16] px-1.5 py-0.5 text-[10px] font-extrabold ${
                  swatchCount === n ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                {n}
              </button>
            ))}
            <button
              type="button"
              data-extract-palette-btn
              disabled={snap.paletteBusy}
              onClick={() => void engine.extractPalette(swatchCount)}
              className="inline-flex items-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-[#FF5470] px-2 py-0.5 text-[10px] font-extrabold text-white hover:bg-[#E11D48] disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${snap.paletteBusy ? 'animate-spin' : ''}`} />
              {snap.paletteBusy ? 'Scanning...' : 'Extract'}
            </button>
          </div>
        </div>

        <p className="text-[11px] font-semibold text-[#5C3629]">
          Finds your canvas&apos;s main colors on-device in a snap. Copy Hex/CSS or live-swap any color!
        </p>

        {snap.extractedPalette.length > 0 ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {snap.extractedPalette.map((sw) => (
                <div
                  key={sw.hex}
                  data-palette-swatch={sw.hex}
                  className="flex min-w-0 items-center gap-2 rounded-xl border-2 border-[#3B1F16] bg-white p-1.5"
                >
                  <span
                    className="h-8 w-8 shrink-0 rounded-lg border-2 border-[#3B1F16]"
                    style={{ backgroundColor: sw.hex }}
                    title={`${sw.name} • ${sw.hex} (${sw.percentage}%)`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-[10px] font-extrabold text-[#3B1F16]">
                      {sw.hex}
                    </p>
                    <p className="truncate text-[9px] font-bold text-[#6B4436]">
                      {sw.name} • {sw.percentage}%
                    </p>
                    <div className="mt-0.5 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => copyText(sw.hex, `hex-${sw.hex}`)}
                        className="inline-flex items-center gap-0.5 rounded border border-[#3B1F16]/40 bg-[#FFF9F2] px-1 py-0.2 text-[9px] font-extrabold hover:bg-[#FFD23F]"
                        title={`Copy ${sw.hex}`}
                      >
                        {copiedId === `hex-${sw.hex}` ? (
                          <Check className="h-2.5 w-2.5 text-[#15803D]" />
                        ) : (
                          <Copy className="h-2.5 w-2.5" />
                        )}
                        {copiedId === `hex-${sw.hex}` ? 'Copied' : 'Hex'}
                      </button>
                      <button
                        type="button"
                        data-swap-swatch={sw.hex}
                        onClick={() => engine.addColorReplacement(sw.hex, customTargetHex)}
                        className="inline-flex items-center gap-0.5 rounded border border-[#3B1F16] bg-[#E0F2FE] px-1 py-0.2 text-[9px] font-extrabold hover:bg-[#7DD3FC]"
                        title="Live-replace this color non-destructively"
                      >
                        <Repeat className="h-2.5 w-2.5" /> Swap
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-copy-all-hex
                onClick={() => copyText(formatPaletteHexList(snap.extractedPalette), 'all-hex')}
                className="inline-flex items-center justify-center gap-1 rounded-xl border-2 border-[#3B1F16] bg-white py-1 text-[10px] font-extrabold hover:bg-[#FFD23F]"
              >
                {copiedId === 'all-hex' ? <Check className="h-3 w-3 text-[#15803D]" /> : <Copy className="h-3 w-3" />}
                {copiedId === 'all-hex' ? 'Copied All Hex!' : 'Copy All Hex'}
              </button>
              <button
                type="button"
                data-copy-css-vars
                onClick={() => copyText(formatPaletteCssVariables(snap.extractedPalette), 'css-vars')}
                className="inline-flex items-center justify-center gap-1 rounded-xl border-2 border-[#3B1F16] bg-[#FFD23F] py-1 text-[10px] font-extrabold hover:bg-[#FDE047]"
              >
                {copiedId === 'css-vars' ? <Check className="h-3 w-3 text-[#15803D]" /> : <Copy className="h-3 w-3" />}
                {copiedId === 'css-vars' ? 'Copied CSS Vars!' : 'Copy CSS Vars'}
              </button>
            </div>
          </>
        ) : (
          <p className="rounded-xl border border-dashed border-[#3B1F16]/40 bg-white/80 p-2 text-center text-[11px] font-bold text-[#6B4436]">
            Click Extract above to pull out your top colors!
          </p>
        )}
      </div>

      {/* 2. Live Non-Destructive Color Replacement */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#E0F2FE] p-3">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
            <Repeat className="h-4 w-4 text-[#0284C7]" /> Live Color Swap ({swapRules.length})
          </p>
          {swapRules.length > 0 && (
            <button
              type="button"
              onClick={() => engine.clearColorReplacements()}
              className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold text-[#BE123C] hover:bg-[#FFE4E6]"
            >
              Clear All
            </button>
          )}
        </div>

        {/* Custom Swap Adder */}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5 rounded-xl border-2 border-[#3B1F16] bg-white p-2">
          <div className="flex items-center gap-1.5">
            <label className="flex items-center gap-1 text-[10px] font-extrabold">
              From
              <input
                type="color"
                value={customSourceHex}
                onChange={(e) => setCustomSourceHex(e.target.value.toUpperCase())}
                className="h-6 w-7 cursor-pointer rounded border border-[#3B1F16]"
              />
            </label>
            <ArrowRight className="h-3.5 w-3.5 text-[#5C3629]" />
            <label className="flex items-center gap-1 text-[10px] font-extrabold">
              To
              <input
                type="color"
                value={customTargetHex}
                onChange={(e) => setCustomTargetHex(e.target.value.toUpperCase())}
                className="h-6 w-7 cursor-pointer rounded border border-[#3B1F16]"
              />
            </label>
          </div>
          <button
            type="button"
            data-add-color-swap-btn
            onClick={() => engine.addColorReplacement(customSourceHex, customTargetHex)}
            className="inline-flex items-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-[#57CC99] px-2 py-1 text-[10px] font-extrabold hover:bg-[#4ADE80]"
          >
            <Plus className="h-3 w-3" /> Add Swap
          </button>
        </div>

        {swapRules.length > 0 && (
          <div className="space-y-2">
            {swapRules.map((rule) => (
              <div
                key={rule.id}
                data-color-swap-rule={rule.id}
                className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-white p-2"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) =>
                        engine.updateColorReplacement(rule.id, { enabled: e.target.checked }, true)
                      }
                      className="accent-[#FF5470]"
                      title="Toggle this color swap on/off"
                    />
                    <input
                      type="color"
                      value={rule.sourceHex}
                      onChange={(e) =>
                        engine.updateColorReplacement(rule.id, { sourceHex: e.target.value.toUpperCase() })
                      }
                      className="h-5 w-6 cursor-pointer rounded border border-[#3B1F16]"
                      title="Source color to match"
                    />
                    <ArrowRight className="h-3 w-3 text-[#5C3629]" />
                    <input
                      type="color"
                      value={rule.targetHex}
                      onChange={(e) =>
                        engine.updateColorReplacement(rule.id, { targetHex: e.target.value.toUpperCase() })
                      }
                      className="h-5 w-6 cursor-pointer rounded border border-[#3B1F16]"
                      title="New replacement color"
                    />
                    <span className="font-mono text-[10px] font-extrabold text-[#3B1F16]">
                      {rule.targetHex}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => engine.removeColorReplacement(rule.id)}
                    aria-label="Remove color swap"
                    className="rounded p-0.5 text-[#FF5470] hover:bg-[#FFF0F6]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-bold">
                    Match Range: {rule.tolerance}%
                    <input
                      type="range"
                      min={1}
                      max={100}
                      value={rule.tolerance}
                      onChange={(e) =>
                        engine.updateColorReplacement(rule.id, { tolerance: Number(e.target.value) })
                      }
                      className="pig-slider"
                    />
                  </label>
                  <label className="text-[10px] font-bold">
                    Soft Blend: {rule.softness}%
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={rule.softness}
                      onChange={(e) =>
                        engine.updateColorReplacement(rule.id, { softness: Number(e.target.value) })
                      }
                      className="pig-slider"
                    />
                  </label>
                </div>

                <label className="flex items-center gap-1.5 text-[10px] font-bold text-[#5C3629]">
                  <input
                    type="checkbox"
                    checked={rule.preserveLuminance}
                    onChange={(e) =>
                      engine.updateColorReplacement(
                        rule.id,
                        { preserveLuminance: e.target.checked },
                        true
                      )
                    }
                    className="accent-[#0284C7]"
                  />
                  Keep natural light &amp; shadows (Preserve Luminance)
                </label>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Live Colorblindness (CVD) Simulator (Viewport-Only) */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
            <Eye className="h-4 w-4 text-[#FF5470]" /> Colorblindness Preview
          </p>
          {snap.doc.colorProofing !== 'none' && (
            <button
              type="button"
              onClick={() => engine.setColorProofing('none')}
              className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
            >
              Reset
            </button>
          )}
        </div>
        <p className="text-[10px] font-semibold text-[#5C3629]">
          Check how everyone sees your art in real time — exported images always keep full original color!
        </p>
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
          {CVD_PROFILES.map((profile) => {
            const active = snap.doc.colorProofing === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                data-cvd-mode={profile.id}
                onClick={() => engine.setColorProofing(profile.id)}
                title={`${profile.label}: ${profile.plainHint}`}
                className={`rounded-xl border-2 border-[#3B1F16] px-2 py-1.5 text-left transition-colors ${
                  active ? 'bg-[#FF5470] text-white' : 'bg-white text-[#3B1F16] hover:bg-[#FFF0F6]'
                }`}
              >
                <p className="truncate font-display text-[11px] font-extrabold">
                  {profile.shortLabel}
                </p>
                <p className={`truncate text-[9px] font-bold ${active ? 'text-white/90' : 'text-[#6B4436]'}`}>
                  {profile.prevalence}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Live Text WCAG AA / AAA Readability Checker */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
            <Sparkles className="h-4 w-4 text-[#15803D]" /> Text Readability (WCAG)
          </p>
          {lowContrastCount > 0 && (
            <button
              type="button"
              data-wcag-fix-all
              onClick={() => engine.autoFixAllLowContrastText()}
              className="rounded-lg border-2 border-[#3B1F16] bg-[#57CC99] px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#4ADE80]"
            >
              Fix All ({lowContrastCount})
            </button>
          )}
        </div>

        {wcagAudits.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#3B1F16]/35 bg-white p-2 text-center text-[11px] font-bold text-[#6B4436]">
            No visible Text layers yet — add a title to check live readability!
          </p>
        ) : (
          <div className="space-y-1.5">
            {wcagAudits.map((item) => {
              const isGood = item.wcag.grade === 'AAA' || item.wcag.grade === 'AA';
              const isWarn = item.wcag.grade === 'AA Large';
              return (
                <div
                  key={item.layerId}
                  data-wcag-audit-row={item.layerId}
                  data-wcag-grade={item.wcag.grade}
                  className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border-2 border-[#3B1F16] p-2 ${
                    isGood ? 'bg-[#DCFCE7]' : isWarn ? 'bg-[#FFF8D6]' : 'bg-[#FFE4E6]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 border-[#3B1F16] text-[11px] font-extrabold"
                      style={{ backgroundColor: item.backdropHex, color: item.textHex }}
                      title={`Text ${item.textHex} over rendered pixels ${item.backdropHex}`}
                    >
                      Aa
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-display text-[11px] font-extrabold text-[#3B1F16]">
                        {item.textPreview}
                      </p>
                      <p className="flex items-center gap-1 text-[10px] font-extrabold text-[#5C3629]">
                        {item.wcag.grade === 'Fail' ? (
                          <AlertTriangle className="h-3 w-3 shrink-0 text-[#BE123C]" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3 shrink-0 text-[#15803D]" />
                        )}
                        <span>
                          {item.plainBadge} • {item.wcag.ratioLabel}
                        </span>
                      </p>
                    </div>
                  </div>
                  {item.wcag.grade !== 'AAA' && (
                    <button
                      type="button"
                      data-wcag-fix-layer={item.layerId}
                      onClick={() => engine.autoFixTextLayerContrast(item.layerId)}
                      className="shrink-0 rounded-lg border-2 border-[#3B1F16] bg-white px-2 py-1 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                      title={`Switch to ${item.suggestedFillColor} for ${item.suggestedRatio.toFixed(1)}:1 contrast`}
                    >
                      Fix Contrast
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
