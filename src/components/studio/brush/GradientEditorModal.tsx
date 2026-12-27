import React, { useState } from 'react';
import { Blend, Plus, Trash2, X } from 'lucide-react';
import { BUILTIN_GRADIENT_PRESETS } from '@/lib/studio/brush/brushPresets';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import type { GradientStop, GradientToolType } from '@/lib/studio/types';

interface GradientEditorModalProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

const GRADIENT_STYLES: Array<{ id: GradientToolType; label: string }> = [
  { id: 'linear', label: 'Linear' },
  { id: 'radial', label: 'Radial' },
  { id: 'angle', label: 'Angle (Conic)' },
  { id: 'reflected', label: 'Reflected' },
  { id: 'diamond', label: 'Diamond' },
];

export const GradientEditorModal: React.FC<GradientEditorModalProps> = ({ engine, snap }) => {
  const [selectedIdx, setSelectedIdx] = useState(0);

  if (!snap.gradientModalOpen) return null;

  const stops = snap.gradientConfig.stops;
  const safeIdx = Math.max(0, Math.min(stops.length - 1, selectedIdx));
  const activeStop = stops[safeIdx] ?? stops[0];

  const updateStop = (idx: number, patch: Partial<GradientStop>) => {
    const next = stops.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    engine.updateGradientConfig({ stops: next });
  };

  const addStop = () => {
    const mid = Math.min(0.95, Math.max(0.05, (activeStop?.offset ?? 0.5) * 0.5 + 0.25));
    const next: GradientStop[] = [...stops, { offset: +mid.toFixed(2), color: '#57CC99', opacity: 1 }];
    engine.updateGradientConfig({ stops: next });
    setSelectedIdx(next.length - 1);
  };

  const removeStop = (idx: number) => {
    if (stops.length <= 2) return;
    const next = stops.filter((_, i) => i !== idx);
    engine.updateGradientConfig({ stops: next });
    setSelectedIdx(Math.max(0, idx - 1));
  };

  const sortedForCss = [...stops].sort((a, b) => a.offset - b.offset);
  const cssGrad = `linear-gradient(90deg, ${sortedForCss
    .map((s) => `${s.color} ${Math.round(s.offset * 100)}%`)
    .join(', ')})`;

  return (
    <div
      data-gradient-editor-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Multi-Stop Gradient Editor"
    >
      <div className="comic-card w-full max-w-lg space-y-3 bg-white p-4 text-xs">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 font-display text-base font-extrabold text-[#3B1F16]">
            <Blend className="h-4 w-4 text-[#FF5470]" /> Multi-Stop Gradient Editor
          </h3>
          <button
            type="button"
            onClick={() => engine.setGradientModalOpen(false)}
            className="rounded-lg border-2 border-[#3B1F16] bg-[#FFF9F2] p-1 hover:bg-[#FFD23F]"
            aria-label="Close Gradient Editor"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Built-in Gradient Presets */}
        <div className="grid grid-cols-3 gap-1.5">
          {BUILTIN_GRADIENT_PRESETS.map((preset) => {
            const bg = `linear-gradient(90deg, ${preset.stops
              .map((s) => `${s.color} ${Math.round(s.offset * 100)}%`)
              .join(', ')})`;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  engine.updateGradientConfig({
                    stops: preset.stops.map((s) => ({ ...s })),
                  });
                  setSelectedIdx(0);
                }}
                className="flex flex-col gap-1 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-1.5 text-left hover:bg-[#FFF0F6]"
              >
                <span
                  className="block h-4 w-full rounded-md border border-[#3B1F16]/50"
                  style={{ background: bg }}
                />
                <span className="truncate text-[10px] font-extrabold">{preset.name}</span>
              </button>
            );
          })}
        </div>

        {/* Live Gradient Ramp + Clickable Stop Pins */}
        <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
          <div
            className="checkerboard-bg relative h-10 w-full overflow-hidden rounded-xl border-2 border-[#3B1F16]"
          >
            <div className="h-full w-full" style={{ background: cssGrad }} />
          </div>

          <div className="relative h-7 w-full">
            {stops.map((st, idx) => (
              <button
                key={`${idx}-${st.offset}`}
                type="button"
                onClick={() => setSelectedIdx(idx)}
                style={{ left: `calc(${Math.round(st.offset * 100)}% - 10px)` }}
                title={`Stop ${idx + 1}: ${st.color} at ${Math.round(st.offset * 100)}%`}
                className={`absolute top-0 flex h-6 w-5 items-center justify-center rounded-md border-2 border-[#3B1F16] transition-transform ${
                  safeIdx === idx ? 'z-10 scale-110 ring-2 ring-[#FFD23F]' : ''
                }`}
              >
                <span
                  className="h-3.5 w-3 rounded-sm border border-[#3B1F16]/40"
                  style={{ backgroundColor: st.color }}
                />
              </button>
            ))}
          </div>

          {activeStop && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="flex items-center gap-1.5 font-bold">
                <span>Color:</span>
                <input
                  type="color"
                  value={activeStop.color}
                  onChange={(e) => updateStop(safeIdx, { color: e.target.value })}
                  className="h-7 w-9 cursor-pointer rounded border-2 border-[#3B1F16] bg-white p-0.5"
                />
              </label>
              <div>
                <label className="font-bold">
                  Position: {Math.round(activeStop.offset * 100)}%
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(activeStop.offset * 100)}
                  onChange={(e) => updateStop(safeIdx, { offset: Number(e.target.value) / 100 })}
                  className="pig-slider"
                />
              </div>
              <div>
                <label className="font-bold">
                  Opacity: {Math.round((activeStop.opacity ?? 1) * 100)}%
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round((activeStop.opacity ?? 1) * 100)}
                  onChange={(e) => updateStop(safeIdx, { opacity: Number(e.target.value) / 100 })}
                  className="pig-slider"
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={addStop}
              className="inline-flex items-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-[#57CC99] px-2.5 py-1 text-[11px] font-extrabold"
            >
              <Plus className="h-3.5 w-3.5" /> Add Color Stop
            </button>
            <button
              type="button"
              disabled={stops.length <= 2}
              onClick={() => removeStop(safeIdx)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-1 text-[11px] font-extrabold text-[#FF5470] disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" /> Delete Stop
            </button>
          </div>
        </div>

        {/* Gradient Type & Done */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            {GRADIENT_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => engine.updateGradientConfig({ type: st.id })}
                className={`rounded-lg border border-[#3B1F16] px-2 py-1 text-[10px] font-extrabold ${
                  snap.gradientConfig.type === st.id ? 'bg-[#FFD23F]' : 'bg-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              engine.selectTool('gradient');
              engine.setGradientModalOpen(false);
            }}
            className="comic-btn comic-btn-yellow px-4 py-1.5 text-xs"
          >
            Use Gradient
          </button>
        </div>
      </div>
    </div>
  );
};
