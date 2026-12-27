import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Blend,
  Droplets,
  Eraser,
  Grid3X3,
  PaintBucket,
  Paintbrush,
  Pipette,
  Sparkles,
  Stamp,
  Sun,
  Trash2,
  Wand2,
} from 'lucide-react';
import { BUILTIN_BRUSH_PRESETS } from '@/lib/studio/brush/brushPresets';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import type {
  DodgeBurnMode,
  GradientToolType,
  SmudgeBlurMode,
  SymmetryMode,
  TonalRange,
} from '@/lib/studio/types';

interface BrushInspectorProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

const SYMMETRY_MODES: Array<{ id: SymmetryMode; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'vertical', label: 'Mirror L/R' },
  { id: 'horizontal', label: 'Mirror T/B' },
  { id: 'quad', label: '4-Way' },
  { id: 'radial', label: 'Radial' },
  { id: 'mandala', label: 'Mandala' },
];

const GRADIENT_TYPES: Array<{ id: GradientToolType; label: string }> = [
  { id: 'linear', label: 'Linear' },
  { id: 'radial', label: 'Radial' },
  { id: 'angle', label: 'Angle' },
  { id: 'reflected', label: 'Mirror' },
  { id: 'diamond', label: 'Diamond' },
];

function buildGradientCss(snap: StudioUISnapshot): string {
  const sorted = [...snap.gradientConfig.stops].sort((a, b) => a.offset - b.offset);
  const stops = (snap.gradientConfig.reverse ? [...sorted].reverse() : sorted).map((s) => {
    const pos = Math.round((snap.gradientConfig.reverse ? 1 - s.offset : s.offset) * 100);
    return `${s.color} ${pos}%`;
  });
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

export const BrushInspector: React.FC<BrushInspectorProps> = ({ engine, snap }) => {
  const [customTipName, setCustomTipName] = useState('');
  const b = snap.brush;
  const sym = snap.symmetry;

  return (
    <div
      data-brush-inspector
      className="max-h-[580px] min-w-0 max-w-full space-y-2.5 overflow-y-auto pr-0.5 text-xs"
    >
      {/* Active Retouch / Fill / Gradient Contextual Card */}
      {snap.activeTool === 'clone-stamp' && (
        <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            <Stamp className="h-3.5 w-3.5 text-[#FF5470]" /> Clone Stamp
          </p>
          <p className="text-[10px] font-bold text-[#5C3629]">
            {snap.cloneSource
              ? `Source pinned at (${snap.cloneSource.x}, ${snap.cloneSource.y}) — paint anywhere to copy!`
              : 'Hold Alt + Click any spot on the canvas to pick what to copy.'}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={snap.cloneAligned}
                onChange={(e) => engine.setCloneAligned(e.target.checked)}
                className="accent-[#FF5470]"
              />
              Keep Offset Aligned
            </label>
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={snap.cloneSampleAllLayers}
                onChange={(e) => engine.setCloneSampleAllLayers(e.target.checked)}
                className="accent-[#FF5470]"
              />
              All Layers
            </label>
            {snap.cloneSource && (
              <button
                type="button"
                onClick={() => engine.setCloneSource(null)}
                className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFF0F6]"
              >
                Clear Source
              </button>
            )}
          </div>
        </div>
      )}

      {snap.activeTool === 'spot-heal' && (
        <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#DCFCE7] p-2.5">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            <Wand2 className="h-3.5 w-3.5 text-[#14532D]" /> Spot Heal &amp; Magic Fill
          </p>
          <div className="grid grid-cols-2 gap-1">
            {(
              [
                ['spot', 'Auto Spot Heal'],
                ['manual', 'Alt+Click Heal'],
              ] as const
            ).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                onClick={() => engine.setHealMode(m)}
                className={`rounded-lg border border-[#3B1F16] py-1 text-[10px] font-extrabold ${
                  snap.healMode === m ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 pt-0.5">
            <select
              aria-label="Content-Aware Fill Method"
              value={snap.contentAwareMethod}
              onChange={(e) => engine.setContentAwareMethod(e.target.value as 'telea' | 'patch')}
              className="comic-input min-w-0 flex-1 py-1 text-[10px] font-bold"
            >
              <option value="telea">Fast Smooth Fill (Telea)</option>
              <option value="patch">Texture Match Fill (Patch)</option>
            </select>
            <button
              type="button"
              disabled={!snap.hasSelection || snap.retouchBusy}
              data-content-aware-fill-btn
              onClick={() => void engine.runContentAwareFill()}
              className="shrink-0 rounded-xl border-2 border-[#3B1F16] bg-[#FFD23F] px-2 py-1 text-[10px] font-extrabold disabled:opacity-45"
            >
              {snap.retouchBusy ? 'Filling...' : 'Magic Fill'}
            </button>
          </div>
        </div>
      )}

      {snap.activeTool === 'dodge-burn' && (
        <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            <Sun className="h-3.5 w-3.5 text-[#FF5470]" /> Light, Dark &amp; Color Pop
          </p>
          <div className="grid grid-cols-2 gap-1">
            {(
              [
                ['dodge', 'Brighten (Dodge)'],
                ['burn', 'Darken (Burn)'],
                ['sponge-sat', 'Boost Color'],
                ['sponge-desat', 'Fade Color'],
              ] as Array<[DodgeBurnMode, string]>
            ).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                onClick={() => engine.setDodgeBurnConfig({ mode: m })}
                className={`rounded-lg border border-[#3B1F16] py-1 text-[10px] font-extrabold ${
                  snap.dodgeBurnMode === m ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                ['shadows', 'Shadows'],
                ['midtones', 'Midtones'],
                ['highlights', 'Highlights'],
              ] as Array<[TonalRange, string]>
            ).map(([r, lbl]) => (
              <button
                key={r}
                type="button"
                onClick={() => engine.setDodgeBurnConfig({ range: r })}
                className={`rounded-lg border border-[#3B1F16] py-0.5 text-[10px] font-extrabold ${
                  snap.dodgeBurnRange === r ? 'bg-[#FF85B3]' : 'bg-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div>
            <label className="font-bold">
              Strength: {Math.round(snap.dodgeBurnStrength * 100)}%
            </label>
            <input
              type="range"
              min={5}
              max={100}
              value={Math.round(snap.dodgeBurnStrength * 100)}
              onChange={(e) => engine.setDodgeBurnConfig({ strength: Number(e.target.value) / 100 })}
              className="pig-slider"
            />
          </div>
        </div>
      )}

      {snap.activeTool === 'smudge-blur' && (
        <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#E0F2FE] p-2.5">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            <Droplets className="h-3.5 w-3.5 text-[#0284C7]" /> Smudge, Blur &amp; Sharpen
          </p>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                ['smudge', 'Smudge'],
                ['blur', 'Soften'],
                ['sharpen', 'Sharpen'],
              ] as Array<[SmudgeBlurMode, string]>
            ).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                onClick={() => engine.setSmudgeBlurConfig({ mode: m })}
                className={`rounded-lg border border-[#3B1F16] py-1 text-[10px] font-extrabold ${
                  snap.smudgeBlurMode === m ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div>
            <label className="font-bold">
              Strength: {Math.round(snap.smudgeBlurStrength * 100)}%
            </label>
            <input
              type="range"
              min={10}
              max={100}
              value={Math.round(snap.smudgeBlurStrength * 100)}
              onChange={(e) => engine.setSmudgeBlurConfig({ strength: Number(e.target.value) / 100 })}
              className="pig-slider"
            />
          </div>
        </div>
      )}

      {snap.activeTool === 'paint-bucket' && (
        <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-2.5">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            <PaintBucket className="h-3.5 w-3.5 text-[#FF5470]" /> Paint Bucket Fill
          </p>
          <div>
            <label className="font-bold">Color Match Tolerance: {snap.bucketTolerance}%</label>
            <input
              type="range"
              min={0}
              max={100}
              value={snap.bucketTolerance}
              onChange={(e) => engine.setBucketConfig({ tolerance: Number(e.target.value) })}
              className="pig-slider"
            />
          </div>
          <div className="flex flex-wrap gap-3 text-[10px] font-bold">
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={snap.bucketContiguous}
                onChange={(e) => engine.setBucketConfig({ contiguous: e.target.checked })}
                className="accent-[#FF5470]"
              />
              Connected Area Only
            </label>
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={snap.bucketSampleAllLayers}
                onChange={(e) => engine.setBucketConfig({ sampleAllLayers: e.target.checked })}
                className="accent-[#FF5470]"
              />
              Sample All Layers
            </label>
          </div>
        </div>
      )}

      {snap.activeTool === 'gradient' && (
        <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#F3E8FF] p-2.5">
          <div className="flex items-center justify-between gap-1">
            <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
              <Blend className="h-3.5 w-3.5 text-[#A855F7]" /> Gradient Tool
            </p>
            <button
              type="button"
              data-open-gradient-editor
              onClick={() => engine.setGradientModalOpen(true)}
              className="rounded-lg border border-[#3B1F16] bg-[#FFD23F] px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFE375]"
            >
              Edit Colors...
            </button>
          </div>
          <button
            type="button"
            onClick={() => engine.setGradientModalOpen(true)}
            className="h-6 w-full rounded-xl border-2 border-[#3B1F16]"
            style={{ background: buildGradientCss(snap) }}
            title="Click to open Multi-Stop Gradient Editor"
          />
          <div className="grid grid-cols-5 gap-1">
            {GRADIENT_TYPES.map((gt) => (
              <button
                key={gt.id}
                type="button"
                onClick={() => engine.updateGradientConfig({ type: gt.id })}
                className={`rounded-lg border border-[#3B1F16] py-1 text-[9px] font-extrabold ${
                  snap.gradientConfig.type === gt.id ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                {gt.label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={snap.gradientConfig.reverse}
                onChange={(e) => engine.updateGradientConfig({ reverse: e.target.checked })}
                className="accent-[#FF5470]"
              />
              Reverse
            </label>
            <span className="text-[#5C3629]">Opacity: {snap.gradientConfig.opacity}%</span>
          </div>
          <input
            type="range"
            min={5}
            max={100}
            value={snap.gradientConfig.opacity}
            onChange={(e) => engine.updateGradientConfig({ opacity: Number(e.target.value) })}
            className="pig-slider"
          />
        </div>
      )}

      {/* Color Picker & Recent Swatches */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <label className="flex items-center gap-1 font-extrabold">
              <input
                type="color"
                value={b.color}
                onChange={(e) => engine.updateBrushSettings({ color: e.target.value })}
                aria-label="Primary brush color"
                className="h-7 w-7 cursor-pointer rounded-lg border-2 border-[#3B1F16] bg-white p-0.5"
              />
              <span className="text-[11px]">{b.color}</span>
            </label>
            <button
              type="button"
              onClick={() => engine.swapBrushColors()}
              title="Swap Primary & Secondary Colors"
              className="rounded-lg border border-[#3B1F16] bg-white p-1 hover:bg-[#FFD23F]"
            >
              <ArrowLeftRight className="h-3 w-3" />
            </button>
            <input
              type="color"
              value={b.secondaryColor}
              onChange={(e) => engine.updateBrushSettings({ secondaryColor: e.target.value })}
              aria-label="Secondary brush color"
              className="h-6 w-6 cursor-pointer rounded-lg border-2 border-[#3B1F16] bg-white p-0.5"
            />
          </div>
          <button
            type="button"
            onClick={() => engine.selectTool('eyedropper')}
            className={`inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] px-2 py-1 text-[10px] font-extrabold ${
              snap.activeTool === 'eyedropper' ? 'bg-[#FFD23F]' : 'bg-white hover:bg-[#FFF0F6]'
            }`}
            title="Color Picker Loupe (I)"
          >
            <Pipette className="h-3 w-3 text-[#FF5470]" /> Loupe
          </button>
        </div>

        {/* Recent Swatches */}
        <div className="flex flex-wrap gap-1">
          {snap.colorSwatches.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => engine.updateBrushSettings({ color: hex })}
              title={`Use swatch ${hex}`}
              className={`h-5 w-5 rounded-md border-2 transition-transform hover:scale-110 ${
                b.color.toUpperCase() === hex.toUpperCase()
                  ? 'border-[#3B1F16] ring-2 ring-[#FFD23F]'
                  : 'border-[#3B1F16]/60'
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      </div>

      {/* 8 Built-in + Custom Brush Presets */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-2.5">
        <div className="flex items-center justify-between gap-1">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            {snap.activeTool === 'eraser' ? (
              <>
                <Eraser className="h-3.5 w-3.5 text-[#FF5470]" /> Eraser Brush Tips
              </>
            ) : (
              <>
                <Paintbrush className="h-3.5 w-3.5 text-[#FF5470]" /> Brush Presets
              </>
            )}
          </p>
          <button
            type="button"
            onClick={() => engine.setActiveInspectorTab('wrap')}
            className={`inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] px-1.5 py-0.5 text-[10px] font-extrabold ${
              snap.doc.seamlessWrap.enabled ? 'bg-[#57CC99]' : 'bg-white hover:bg-[#FFD23F]'
            }`}
            title="Jump to Live 3×3 Seamless Wrap Mode"
          >
            <Grid3X3 className="h-3 w-3" /> {snap.doc.seamlessWrap.enabled ? 'Wrap ON' : '3×3 Wrap'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {BUILTIN_BRUSH_PRESETS.map((preset) => {
            const active = b.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-brush-preset={preset.id}
                onClick={() => engine.applyBrushPreset(preset.id)}
                title={preset.plainHint}
                className={`flex min-w-0 items-center justify-between gap-1 rounded-xl border-2 border-[#3B1F16] px-2 py-1.5 text-left text-[10px] font-extrabold transition-colors ${
                  active
                    ? 'bg-[#FFD23F] shadow-[1.5px_1.5px_0_#3B1F16]'
                    : 'bg-white hover:bg-[#FFF9F2]'
                }`}
              >
                <span className="min-w-0 truncate">{preset.name}</span>
                {preset.badge && (
                  <span className="shrink-0 rounded bg-[#FFF0F6] px-1 py-0.5 text-[8px] text-[#FF5470]">
                    {preset.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Custom Brush Presets from Cutout Selection */}
        {snap.customBrushPresets.length > 0 && (
          <div className="space-y-1 pt-1">
            <p className="text-[10px] font-extrabold text-[#5C3629]">Your Custom Stamps</p>
            {snap.customBrushPresets.map((cp) => (
              <div
                key={cp.id}
                className={`flex items-center justify-between gap-1 rounded-xl border-2 border-[#3B1F16] px-2 py-1 text-[10px] font-extrabold ${
                  b.presetId === cp.id ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => engine.applyBrushPreset(cp.id)}
                  className="min-w-0 flex-1 truncate text-left"
                >
                  {cp.name}
                </button>
                <button
                  type="button"
                  onClick={() => engine.deleteCustomBrushPreset(cp.id)}
                  aria-label={`Delete ${cp.name}`}
                  className="rounded p-0.5 text-[#FF5470] hover:bg-[#FFF0F6]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex min-w-0 gap-1 pt-1">
          <input
            type="text"
            value={customTipName}
            onChange={(e) => setCustomTipName(e.target.value)}
            placeholder="Custom stamp name..."
            className="comic-input min-w-0 flex-1 py-1 text-[10px]"
          />
          <button
            type="button"
            disabled={!snap.hasSelection}
            data-create-custom-brush
            onClick={() => {
              engine.createCustomBrushFromSelection(customTipName);
              setCustomTipName('');
            }}
            title="Capture your active cutout selection as a reusable custom brush tip"
            className="shrink-0 rounded-xl border-2 border-[#3B1F16] bg-[#57CC99] px-2 py-1 text-[10px] font-extrabold disabled:opacity-45"
          >
            + Tip from Cutout
          </button>
        </div>
      </div>

      {/* Core Brush Feel Sliders */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-white p-2.5">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="font-bold">Size: {b.size}px</label>
            <input
              type="range"
              min={1}
              max={200}
              value={b.size}
              onChange={(e) => engine.updateBrushSettings({ size: Number(e.target.value) })}
              className="pig-slider"
            />
          </div>
          <div>
            <label className="font-bold">Hardness: {Math.round(b.hardness * 100)}%</label>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(b.hardness * 100)}
              onChange={(e) => engine.updateBrushSettings({ hardness: Number(e.target.value) / 100 })}
              className="pig-slider"
            />
          </div>
          <div>
            <label className="font-bold">Opacity: {Math.round(b.opacity * 100)}%</label>
            <input
              type="range"
              min={5}
              max={100}
              value={Math.round(b.opacity * 100)}
              onChange={(e) => engine.updateBrushSettings({ opacity: Number(e.target.value) / 100 })}
              className="pig-slider"
            />
          </div>
          <div>
            <label className="font-bold">Flow: {Math.round(b.flow * 100)}%</label>
            <input
              type="range"
              min={5}
              max={100}
              value={Math.round(b.flow * 100)}
              onChange={(e) => engine.updateBrushSettings({ flow: Number(e.target.value) / 100 })}
              className="pig-slider"
            />
          </div>
        </div>

        <div>
          <label className="font-bold">
            Steady Hand (Pull-String Smoothing): {Math.round(b.smoothing * 100)}%
          </label>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(b.smoothing * 100)}
            onChange={(e) => engine.updateBrushSettings({ smoothing: Number(e.target.value) / 100 })}
            className="pig-slider"
          />
        </div>

        {/* Pro Dynamics: Spacing, Scatter, Jitter, Pen Pressure & Tilt */}
        {snap.workspaceMode === 'pro' && (
          <div className="space-y-2 border-t border-[#3B1F16]/15 pt-2">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold">Spacing: {Math.round(b.spacing * 100)}%</label>
                <input
                  type="range"
                  min={5}
                  max={150}
                  value={Math.round(b.spacing * 100)}
                  onChange={(e) => engine.updateBrushSettings({ spacing: Number(e.target.value) / 100 })}
                  className="pig-slider"
                />
              </div>
              <div>
                <label className="font-bold">Scatter: {Math.round(b.scatter * 100)}%</label>
                <input
                  type="range"
                  min={0}
                  max={200}
                  value={Math.round(b.scatter * 100)}
                  onChange={(e) => engine.updateBrushSettings({ scatter: Number(e.target.value) / 100 })}
                  className="pig-slider"
                />
              </div>
              <div>
                <label className="font-bold">Size Jitter: {Math.round(b.sizeJitter * 100)}%</label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(b.sizeJitter * 100)}
                  onChange={(e) => engine.updateBrushSettings({ sizeJitter: Number(e.target.value) / 100 })}
                  className="pig-slider"
                />
              </div>
              <div>
                <label className="font-bold">Angle Jitter: {Math.round(b.angleJitter * 100)}%</label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(b.angleJitter * 100)}
                  onChange={(e) => engine.updateBrushSettings({ angleJitter: Number(e.target.value) / 100 })}
                  className="pig-slider"
                />
              </div>
            </div>
            <div>
              <label className="font-bold">Rainbow Hue Jitter: {Math.round(b.hueJitter * 100)}%</label>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(b.hueJitter * 100)}
                onChange={(e) => engine.updateBrushSettings({ hueJitter: Number(e.target.value) / 100 })}
                className="pig-slider"
              />
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-bold">
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={b.buildup}
                  onChange={(e) => engine.updateBrushSettings({ buildup: e.target.checked })}
                  className="accent-[#FF5470]"
                />
                Airbrush Buildup
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={b.pressureSize}
                  onChange={(e) => engine.updateBrushSettings({ pressureSize: e.target.checked })}
                  className="accent-[#FF5470]"
                />
                Pen Pressure Size
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={b.pressureOpacity}
                  onChange={(e) => engine.updateBrushSettings({ pressureOpacity: e.target.checked })}
                  className="accent-[#FF5470]"
                />
                Pressure Flow
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={b.tiltShading}
                  onChange={(e) => engine.updateBrushSettings({ tiltShading: e.target.checked })}
                  className="accent-[#FF5470]"
                />
                Stylus Tilt Shading
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Live Symmetry Painting */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#E0F2FE] p-2.5">
        <div className="flex items-center justify-between gap-1">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            <Sparkles className="h-3.5 w-3.5 text-[#0284C7]" /> Live Symmetry Painting
          </p>
          <label className="flex items-center gap-1 text-[10px] font-bold">
            <input
              type="checkbox"
              checked={sym.showGuides}
              onChange={(e) => engine.updateSymmetry({ showGuides: e.target.checked })}
              className="accent-[#0284C7]"
            />
            Guides
          </label>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {SYMMETRY_MODES.map((sm) => (
            <button
              key={sm.id}
              type="button"
              data-symmetry-mode={sm.id}
              onClick={() => engine.updateSymmetry({ mode: sm.id })}
              className={`rounded-lg border border-[#3B1F16] py-1 text-[10px] font-extrabold ${
                sym.mode === sm.id ? 'bg-[#FFD23F] shadow-[1px_1px_0_#3B1F16]' : 'bg-white'
              }`}
            >
              {sm.label}
            </button>
          ))}
        </div>

        {(sym.mode === 'radial' || sym.mode === 'mandala') && (
          <div>
            <label className="font-bold">
              Spokes: {sym.spokes} {sym.mode === 'mandala' ? `(${sym.spokes * 2} mirrored petals)` : ''}
            </label>
            <input
              type="range"
              min={3}
              max={16}
              value={sym.spokes}
              onChange={(e) => engine.updateSymmetry({ spokes: Number(e.target.value) })}
              className="pig-slider"
            />
          </div>
        )}
      </div>
    </div>
  );
};
