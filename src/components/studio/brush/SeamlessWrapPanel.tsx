import React from 'react';
import { Eye, Grid3X3, RefreshCw, Sparkles, Wand2 } from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';

interface SeamlessWrapPanelProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

const WRAP_MODES: Array<{
  id: 'grid' | 'half-drop' | 'half-brick';
  label: string;
  hint: string;
}> = [
  { id: 'grid', label: '3×3 Grid', hint: 'Classic straight repeating tile' },
  { id: 'half-drop', label: 'Half-Drop', hint: 'Wallpaper column offset' },
  { id: 'half-brick', label: 'Brick', hint: 'Staggered row brick offset' },
];

export const SeamlessWrapPanel: React.FC<SeamlessWrapPanelProps> = ({ engine, snap }) => {
  const wrap = snap.doc.seamlessWrap;
  const seam = snap.seamScore;

  const scoreTone =
    !seam
      ? 'bg-white text-[#3B1F16]'
      : seam.score >= 85
        ? 'bg-[#DCFCE7] text-[#14532D]'
        : seam.score >= 60
          ? 'bg-[#FFF8D6] text-[#92400E]'
          : 'bg-[#FFE4E6] text-[#9F1239]';

  return (
    <div
      data-seamless-wrap-panel
      className="max-h-[580px] min-w-0 max-w-full space-y-3 overflow-y-auto pr-0.5 text-xs"
    >
      {/* Main Toggle Card */}
      <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
            <Grid3X3 className="h-4 w-4 text-[#FF5470]" /> Live 3×3 Wrap Paint
          </p>
          <button
            type="button"
            data-seamless-wrap-toggle
            onClick={() => engine.setSeamlessWrapEnabled(!wrap.enabled)}
            className={`rounded-xl border-2 border-[#3B1F16] px-3 py-1 text-[11px] font-extrabold shadow-[2px_2px_0_#3B1F16] transition-colors ${
              wrap.enabled ? 'bg-[#57CC99] text-[#3B1F16]' : 'bg-white text-[#3B1F16] hover:bg-[#FFD23F]'
            }`}
          >
            {wrap.enabled ? 'Wrap ON' : 'Turn Wrap ON'}
          </button>
        </div>

        <p className="text-[11px] font-semibold text-[#5C3629]">
          Paint right across any edge with Brush, Eraser, Clone Stamp, or Gradient and watch strokes
          wrap seamlessly onto the opposite side with a live repeating preview!
        </p>

        {/* Preview Layout Mode */}
        <div className="space-y-1">
          <p className="text-[10px] font-extrabold uppercase text-[#5C3629]">
            Live Preview Layout
          </p>
          <div className="grid grid-cols-3 gap-1">
            {WRAP_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                data-wrap-preview-mode={m.id}
                title={m.hint}
                onClick={() => {
                  if (!wrap.enabled) engine.setSeamlessWrapEnabled(true);
                  engine.setSeamlessWrapPreviewMode(m.id);
                }}
                className={`rounded-xl border-2 border-[#3B1F16] py-1.5 text-[10px] font-extrabold ${
                  wrap.previewMode === m.id
                    ? 'bg-[#FFD23F] shadow-[1.5px_1.5px_0_#3B1F16]'
                    : 'bg-white hover:bg-[#FFF9F2]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Seam Continuity Scoreboard */}
      <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#3B1F16]">
            <Sparkles className="h-3.5 w-3.5 text-[#FF5470]" /> Seam Continuity Score
          </p>
          <button
            type="button"
            disabled={snap.seamBusy}
            data-refresh-seam-score
            onClick={() => void engine.refreshSeamScore()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F] disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${snap.seamBusy ? 'animate-spin' : ''}`} />
            {snap.seamBusy ? 'Checking...' : 'Check'}
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <div
            data-studio-seam-score
            className={`flex h-14 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border-2 border-[#3B1F16] font-display ${scoreTone}`}
          >
            <span className="text-xl leading-none font-extrabold">{seam ? seam.score : '--'}</span>
            <span className="text-[9px] font-bold">/ 100</span>
          </div>
          <div className="min-w-0 flex-1 space-y-1.5 text-[10px] font-bold">
            <div>
              <div className="flex justify-between">
                <span>Left ↔ Right Seam</span>
                <span>{seam ? `${seam.horizontalScore}%` : '--'}</span>
              </div>
              <div className="mt-0.5 h-2 overflow-hidden rounded-full border border-[#3B1F16] bg-white">
                <div
                  className="h-full bg-[#57CC99] transition-all"
                  style={{ width: `${seam ? seam.horizontalScore : 0}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex justify-between">
                <span>Top ↔ Bottom Seam</span>
                <span>{seam ? `${seam.verticalScore}%` : '--'}</span>
              </div>
              <div className="mt-0.5 h-2 overflow-hidden rounded-full border border-[#3B1F16] bg-white">
                <div
                  className="h-full bg-[#38BDF8] transition-all"
                  style={{ width: `${seam ? seam.verticalScore : 0}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <label className="flex items-center gap-1.5 text-[11px] font-bold text-[#3B1F16]">
          <input
            type="checkbox"
            checked={snap.showSeamHeatmap}
            onChange={(e) => engine.setShowSeamHeatmap(e.target.checked)}
            className="accent-[#FF5470]"
          />
          <Eye className="h-3.5 w-3.5 text-[#FF5470]" /> Show Seam Edge Heatmap on Canvas
        </label>
      </div>

      {/* 1-Click Auto Seam Repair */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#DCFCE7] p-3">
        <p className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#14532D]">
          <Wand2 className="h-3.5 w-3.5" /> 1-Click Auto Seam Repair
        </p>
        <p className="text-[10px] font-semibold text-[#14532D]">
          Evens out edge lighting &amp; blends opposite borders smoothly in a background Worker
          (creates a new Seamless Tile layer so your original stays safe!).
        </p>

        <div className="grid grid-cols-2 gap-2 text-[10px]">
          <div>
            <label className="font-bold">Blend Overlap: {snap.seamOverlapPercent}%</label>
            <input
              type="range"
              min={6}
              max={30}
              value={snap.seamOverlapPercent}
              onChange={(e) =>
                engine.setSeamRepairParams({ overlapPercent: Number(e.target.value) })
              }
              className="pig-slider"
            />
          </div>
          <div>
            <label className="font-bold">
              Even Light: {Math.round(snap.seamLightingStrength * 100)}%
            </label>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(snap.seamLightingStrength * 100)}
              onChange={(e) =>
                engine.setSeamRepairParams({ lightingStrength: Number(e.target.value) / 100 })
              }
              className="pig-slider"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={snap.seamBusy}
            data-auto-seam-repair
            onClick={() => void engine.runAutoSeamRepair()}
            className="comic-btn comic-btn-yellow py-1.5 text-[11px] disabled:opacity-50"
          >
            <Wand2 className="h-3.5 w-3.5" />
            {snap.seamBusy ? 'Repairing...' : 'Auto Repair Seams'}
          </button>
          <button
            type="button"
            onClick={() => engine.applyToroidalOffset50()}
            className="comic-btn comic-btn-white py-1.5 text-[11px]"
            title="Shifts edges by 50% right into the center so you can hand-paint over any seam"
          >
            50% Center Offset
          </button>
        </div>
      </div>
    </div>
  );
};
