import React from 'react';
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  createDefaultBlendIf,
  type BlendIfConfig,
  type BlendIfRange,
} from '@/lib/studio/types';

interface BlendIfModalProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

const CHANNEL_OPTIONS: ReadonlyArray<{
  id: BlendIfConfig['channel'];
  label: string;
  gradient: string;
}> = [
  { id: 'gray', label: 'All Brightness (Gray)', gradient: 'linear-gradient(90deg, #111111 0%, #FFFFFF 100%)' },
  { id: 'r', label: 'Red', gradient: 'linear-gradient(90deg, #110000 0%, #EF4444 100%)' },
  { id: 'g', label: 'Green', gradient: 'linear-gradient(90deg, #001100 0%, #22C55E 100%)' },
  { id: 'b', label: 'Blue', gradient: 'linear-gradient(90deg, #000011 0%, #3B82F6 100%)' },
];

interface RangeEditorProps {
  title: string;
  subtitle: string;
  gradient: string;
  range: BlendIfRange;
  onChange: (next: BlendIfRange) => void;
  testPrefix: string;
}

const SplitFeatherRangeEditor: React.FC<RangeEditorProps> = ({
  title,
  subtitle,
  gradient,
  range,
  onChange,
  testPrefix,
}) => {
  const bMinPct = (range.blackMin / 255) * 100;
  const bMaxPct = (range.blackMax / 255) * 100;
  const wMinPct = (range.whiteMin / 255) * 100;
  const wMaxPct = (range.whiteMax / 255) * 100;

  const updateBlackMin = (val: number) => {
    const clamped = Math.max(0, Math.min(255, Math.round(val)));
    onChange({
      ...range,
      blackMin: clamped,
      blackMax: Math.max(clamped, range.blackMax),
    });
  };

  const updateBlackMax = (val: number) => {
    const clamped = Math.max(range.blackMin, Math.min(255, Math.round(val)));
    onChange({ ...range, blackMax: clamped });
  };

  const updateWhiteMin = (val: number) => {
    const clamped = Math.max(0, Math.min(range.whiteMax, Math.round(val)));
    onChange({ ...range, whiteMin: clamped });
  };

  const updateWhiteMax = (val: number) => {
    const clamped = Math.max(0, Math.min(255, Math.round(val)));
    onChange({
      ...range,
      whiteMax: clamped,
      whiteMin: Math.min(range.whiteMin, clamped),
    });
  };

  return (
    <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <p className="font-display text-xs font-extrabold text-[#3B1F16]">{title}</p>
        <span className="text-[10px] font-bold text-[#6B4436]">{subtitle}</span>
      </div>

      {/* Visual Blend-If Channel Bar with Split-Feather Indicators */}
      <div className="relative h-6 w-full overflow-hidden rounded-lg border-2 border-[#3B1F16]">
        <div className="h-full w-full" style={{ background: gradient }} />
        {/* Cut-out dark zone */}
        <div
          className="pointer-events-none absolute inset-y-0 left-0 bg-[#3B1F16]/65"
          style={{ width: `${bMinPct}%` }}
        />
        {/* Dark smooth feather ramp */}
        {bMaxPct > bMinPct && (
          <div
            className="pointer-events-none absolute inset-y-0"
            style={{
              left: `${bMinPct}%`,
              width: `${bMaxPct - bMinPct}%`,
              background: 'linear-gradient(90deg, rgba(59,31,22,0.65), rgba(59,31,22,0))',
            }}
          />
        )}
        {/* Bright smooth feather ramp */}
        {wMaxPct > wMinPct && (
          <div
            className="pointer-events-none absolute inset-y-0"
            style={{
              left: `${wMinPct}%`,
              width: `${wMaxPct - wMinPct}%`,
              background: 'linear-gradient(90deg, rgba(255,84,112,0), rgba(255,84,112,0.6))',
            }}
          />
        )}
        {/* Cut-out bright zone */}
        <div
          className="pointer-events-none absolute inset-y-0 right-0 bg-[#FF5470]/60"
          style={{ width: `${100 - wMaxPct}%` }}
        />
        {/* Marker ticks */}
        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#FFD23F]"
          style={{ left: `${bMinPct}%` }}
        />
        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#FFD23F]"
          style={{ left: `${bMaxPct}%` }}
        />
        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#38BDF8]"
          style={{ left: `${wMinPct}%` }}
        />
        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#38BDF8]"
          style={{ left: `${wMaxPct}%` }}
        />
      </div>

      {/* Numeric Split-Feather Controls (0–255) */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="space-y-1.5 rounded-xl border border-[#3B1F16]/30 bg-white p-2">
          <p className="text-[10px] font-extrabold text-[#3B1F16]">
            Fade Out Dark Pixels ({range.blackMin} – {range.blackMax})
          </p>
          <div>
            <label className="flex justify-between text-[10px] font-bold text-[#5C3629]">
              <span>Hide Darker Than</span>
              <span>{range.blackMin}</span>
            </label>
            <input
              type="range"
              min={0}
              max={255}
              value={range.blackMin}
              data-blendif={`${testPrefix}-blackMin`}
              onChange={(e) => updateBlackMin(Number(e.target.value))}
              className="pig-slider"
            />
          </div>
          <div>
            <label className="flex justify-between text-[10px] font-bold text-[#5C3629]">
              <span>Soft Fade Until (Split)</span>
              <span>{range.blackMax}</span>
            </label>
            <input
              type="range"
              min={0}
              max={255}
              value={range.blackMax}
              data-blendif={`${testPrefix}-blackMax`}
              onChange={(e) => updateBlackMax(Number(e.target.value))}
              className="pig-slider"
            />
          </div>
        </div>

        <div className="space-y-1.5 rounded-xl border border-[#3B1F16]/30 bg-white p-2">
          <p className="text-[10px] font-extrabold text-[#3B1F16]">
            Fade Out Bright Pixels ({range.whiteMin} – {range.whiteMax})
          </p>
          <div>
            <label className="flex justify-between text-[10px] font-bold text-[#5C3629]">
              <span>Soft Fade From (Split)</span>
              <span>{range.whiteMin}</span>
            </label>
            <input
              type="range"
              min={0}
              max={255}
              value={range.whiteMin}
              data-blendif={`${testPrefix}-whiteMin`}
              onChange={(e) => updateWhiteMin(Number(e.target.value))}
              className="pig-slider"
            />
          </div>
          <div>
            <label className="flex justify-between text-[10px] font-bold text-[#5C3629]">
              <span>Hide Brighter Than</span>
              <span>{range.whiteMax}</span>
            </label>
            <input
              type="range"
              min={0}
              max={255}
              value={range.whiteMax}
              data-blendif={`${testPrefix}-whiteMax`}
              onChange={(e) => updateWhiteMax(Number(e.target.value))}
              className="pig-slider"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export const BlendIfModal: React.FC<BlendIfModalProps> = ({ engine, snap }) => {
  const layerId = snap.blendIfModalLayerId;
  if (!layerId) return null;
  const layer = snap.doc.layersById[layerId];
  if (!layer) return null;

  const config: BlendIfConfig = layer.blendIf ?? createDefaultBlendIf();
  const activeChannel = CHANNEL_OPTIONS.find((c) => c.id === config.channel) ?? CHANNEL_OPTIONS[0];

  const updateConfig = (next: BlendIfConfig, record = false) => {
    engine.setLayerBlendIf(layer.id, next, record);
  };

  const applyPreset = (preset: 'remove-black' | 'remove-white' | 'sky-blend' | 'reset') => {
    if (preset === 'reset') {
      engine.setLayerBlendIf(layer.id, undefined, true);
      return;
    }
    if (preset === 'remove-black') {
      updateConfig(
        {
          channel: 'gray',
          thisLayer: { blackMin: 18, blackMax: 70, whiteMin: 255, whiteMax: 255 },
          underlying: { blackMin: 0, blackMax: 0, whiteMin: 255, whiteMax: 255 },
        },
        true
      );
    } else if (preset === 'remove-white') {
      updateConfig(
        {
          channel: 'gray',
          thisLayer: { blackMin: 0, blackMax: 0, whiteMin: 195, whiteMax: 240 },
          underlying: { blackMin: 0, blackMax: 0, whiteMin: 255, whiteMax: 255 },
        },
        true
      );
    } else {
      updateConfig(
        {
          channel: 'gray',
          thisLayer: { blackMin: 0, blackMax: 0, whiteMin: 255, whiteMax: 255 },
          underlying: { blackMin: 0, blackMax: 45, whiteMin: 185, whiteMax: 245 },
        },
        true
      );
    }
  };

  return (
    <div
      data-blendif-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B1F16]/55 p-3 backdrop-blur-xs"
      onClick={() => engine.openBlendIfModal(null)}
    >
      <div
        className="comic-card max-h-[90vh] w-full max-w-lg overflow-y-auto bg-white p-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 font-display text-base font-extrabold text-[#3B1F16]">
              <SlidersHorizontal className="h-4 w-4 text-[#FF5470]" />
              Fade Dark &amp; Bright Pixels (Blend If)
            </h3>
            <p className="mt-0.5 text-[11px] font-semibold text-[#5C3629]">
              Layer: <strong className="text-[#3B1F16]">{layer.name}</strong> — hide shadows or
              highlights smoothly with split-feather ramps!
            </p>
          </div>
          <button
            type="button"
            onClick={() => engine.openBlendIfModal(null)}
            className="rounded-lg border-2 border-[#3B1F16] bg-[#FFF9F2] p-1 hover:bg-[#FFD23F]"
            aria-label="Close Blend If modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Channel Picker */}
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-extrabold text-[#3B1F16]">Channel:</span>
          {CHANNEL_OPTIONS.map((ch) => (
            <button
              key={ch.id}
              type="button"
              data-blendif-channel={ch.id}
              onClick={() => updateConfig({ ...config, channel: ch.id }, true)}
              className={`rounded-lg border-2 border-[#3B1F16] px-2 py-0.5 text-[11px] font-extrabold ${
                config.channel === ch.id ? 'bg-[#FFD23F]' : 'bg-white hover:bg-[#FFF0F6]'
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>

        {/* Plain-English Quick Presets */}
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-extrabold text-[#6B4436]">Quick Tricks:</span>
          <button
            type="button"
            onClick={() => applyPreset('remove-black')}
            className="rounded-lg border border-[#3B1F16] bg-[#FFF0F6] px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
          >
            Fade Black BG
          </button>
          <button
            type="button"
            onClick={() => applyPreset('remove-white')}
            className="rounded-lg border border-[#3B1F16] bg-[#FFF0F6] px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
          >
            Fade White BG
          </button>
          <button
            type="button"
            onClick={() => applyPreset('sky-blend')}
            className="rounded-lg border border-[#3B1F16] bg-[#E0F2FE] px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
          >
            Let Highlights Peek Through
          </button>
        </div>

        <div className="space-y-3">
          <SplitFeatherRangeEditor
            title="This Layer"
            subtitle="Fade out dark or bright pixels on this layer"
            gradient={activeChannel.gradient}
            range={config.thisLayer}
            testPrefix="this"
            onChange={(nextRange) => updateConfig({ ...config, thisLayer: nextRange }, false)}
          />

          <SplitFeatherRangeEditor
            title="Underlying Layer"
            subtitle="Let dark or bright pixels below show through"
            gradient={activeChannel.gradient}
            range={config.underlying}
            testPrefix="under"
            onChange={(nextRange) => updateConfig({ ...config, underlying: nextRange }, false)}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => applyPreset('reset')}
            className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset Blend If
          </button>
          <button
            type="button"
            onClick={() => {
              engine.setLayerBlendIf(layer.id, layer.blendIf, true);
              engine.openBlendIfModal(null);
            }}
            className="comic-btn comic-btn-green px-4 py-1.5 text-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
