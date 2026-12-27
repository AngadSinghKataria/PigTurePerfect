import React from 'react';
import {
  Blend,
  Brush,
  Circle,
  Crop,
  Droplets,
  Eraser,
  Grid,
  Hand,
  Lasso,
  Magnet,
  Maximize2,
  MousePointer2,
  Move,
  PaintBucket,
  Paintbrush,
  PenTool,
  Pipette,
  Shapes,
  Sparkles,
  Square,
  Stamp,
  Sun,
  Type,
  Wand2,
  Waves,
  ZoomIn,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import { toolRegistry, type ToolDefinition } from '@/lib/studio/registries';

interface LeftToolDockProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

function renderToolIcon(icon: ToolDefinition['icon']): React.ReactNode {
  switch (icon) {
    case 'move':
      return <Move className="h-4 w-4 shrink-0" />;
    case 'free-transform':
      return <Maximize2 className="h-4 w-4 shrink-0" />;
    case 'crop':
      return <Crop className="h-4 w-4 shrink-0" />;
    case 'perspective':
      return <Grid className="h-4 w-4 shrink-0" />;
    case 'liquify':
      return <Waves className="h-4 w-4 shrink-0" />;
    case 'mask-paint':
    case 'brush':
      return <Paintbrush className="h-4 w-4 shrink-0" />;
    case 'eraser':
      return <Eraser className="h-4 w-4 shrink-0" />;
    case 'clone':
      return <Stamp className="h-4 w-4 shrink-0" />;
    case 'heal':
      return <Wand2 className="h-4 w-4 shrink-0" />;
    case 'dodge':
      return <Sun className="h-4 w-4 shrink-0" />;
    case 'smudge':
      return <Droplets className="h-4 w-4 shrink-0" />;
    case 'bucket':
      return <PaintBucket className="h-4 w-4 shrink-0" />;
    case 'gradient':
      return <Blend className="h-4 w-4 shrink-0" />;
    case 'eyedropper':
      return <Pipette className="h-4 w-4 shrink-0" />;
    case 'sel-rect':
      return <Square className="h-4 w-4 shrink-0" />;
    case 'sel-ellipse':
      return <Circle className="h-4 w-4 shrink-0" />;
    case 'sel-lasso':
      return <Lasso className="h-4 w-4 shrink-0" />;
    case 'sel-magnetic':
      return <Magnet className="h-4 w-4 shrink-0" />;
    case 'sel-quick':
      return <Brush className="h-4 w-4 shrink-0" />;
    case 'sel-poly':
    case 'sel-pen':
      return <PenTool className="h-4 w-4 shrink-0" />;
    case 'sel-wand':
      return <Wand2 className="h-4 w-4 shrink-0" />;
    case 'hand':
      return <Hand className="h-4 w-4 shrink-0" />;
    case 'zoom':
      return <ZoomIn className="h-4 w-4 shrink-0" />;
    case 'text':
      return <Type className="h-4 w-4 shrink-0" />;
    case 'direct-select':
      return <MousePointer2 className="h-4 w-4 shrink-0" />;
    case 'shape':
      return <Shapes className="h-4 w-4 shrink-0" />;
    default:
      return <Sparkles className="h-4 w-4 shrink-0" />;
  }
}

export const LeftToolDock: React.FC<LeftToolDockProps> = ({ engine, snap }) => {
  const tools = toolRegistry.list(snap.workspaceMode);

  return (
    <aside
      data-studio-tool-dock
      className="comic-card order-2 flex min-w-0 max-w-full flex-col gap-2.5 bg-white p-2.5 sm:p-3 lg:order-1 lg:col-span-2"
    >
      <div className="flex items-center justify-between gap-1">
        <p className="font-display text-xs font-extrabold uppercase text-[#FF5470]">
          Tools
        </p>
        <span className="rounded-full border border-[#3B1F16]/30 bg-[#FFF9F2] px-1.5 py-0.5 text-[10px] font-extrabold text-[#5C3629]">
          {snap.workspaceMode === 'pro' ? 'Pro' : 'Cozy'}
        </span>
      </div>

      {/* Responsive Tool Grid: wraps cleanly on 320px-390px mobile, 2-col on desktop */}
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-2">
        {tools.map((tool) => {
          const active = snap.activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              title={tool.proLabel ? `${tool.tooltip} — (${tool.proLabel})` : tool.tooltip}
              onClick={() => engine.selectTool(tool.id)}
              data-tool-id={tool.id}
              className={`relative flex min-w-0 flex-col items-center justify-center rounded-xl border-2 border-[#3B1F16] px-1 py-2 text-center text-[10px] leading-tight font-extrabold transition-colors ${
                active
                  ? 'bg-[#FFD23F] text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]'
                  : 'bg-[#FFF9F2] text-[#3B1F16] hover:bg-[#FFF0F6]'
              }`}
            >
              {tool.shortcut && (
                <span className="absolute top-0.5 right-1 hidden text-[8px] font-extrabold opacity-45 sm:inline">
                  {tool.shortcut}
                </span>
              )}
              <span className="mb-0.5">{renderToolIcon(tool.icon)}</span>
              <span className="w-full truncate">{tool.label}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => void engine.runSubjectSelect()}
        disabled={snap.subjectBusy}
        className="comic-btn comic-btn-sky w-full py-1.5 text-[11px] disabled:opacity-60"
        title="Automatically find and cut out your main subject right on your device"
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">
          {snap.subjectBusy ? 'Finding Subject...' : 'Magic Cutout (AI)'}
        </span>
      </button>

      {/* Quick Mask Brush Controls right in dock when Mask Brush is selected */}
      {snap.activeTool === 'mask-paint' && (
        <div className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-2 text-[10px]">
          <p className="font-display font-extrabold text-[#3B1F16]">Hide Brush Mode</p>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                [0, 'Hide'],
                [128, 'Fade'],
                [255, 'Show'],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => engine.setMaskBrushVal(val)}
                className={`rounded-lg border border-[#3B1F16] py-0.5 font-extrabold ${
                  snap.maskBrushVal === val ? 'bg-[#3B1F16] text-white' : 'bg-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div>
            <label className="font-bold">Size: {snap.maskBrushSize}px</label>
            <input
              type="range"
              min={6}
              max={140}
              value={snap.maskBrushSize}
              onChange={(e) => engine.setMaskBrushSize(Number(e.target.value))}
              className="pig-slider"
            />
          </div>
        </div>
      )}

      {/* Quick Poly/Pen Action when drawing points */}
      {snap.polyPoints.length >= 3 && (
        <div className="space-y-1 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2">
          <button
            type="button"
            onClick={() => engine.closePolyPath(false)}
            className="comic-btn comic-btn-yellow w-full py-1 text-[10px]"
          >
            Turn Shape Into Cutout
          </button>
          <button
            type="button"
            onClick={() => engine.closePolyPath(true)}
            className="comic-btn comic-btn-pink w-full py-1 text-[10px]"
          >
            Turn Shape Into Mask
          </button>
        </div>
      )}

      {/* Quick Magnetic Lasso Action when dropping anchors */}
      {snap.magneticAnchors.length >= 3 && (
        <div className="space-y-1 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2">
          <button
            type="button"
            onClick={() => engine.closeMagneticLasso(false)}
            className="comic-btn comic-btn-yellow w-full py-1 text-[10px]"
          >
            Finish Magnet Cutout
          </button>
          <button
            type="button"
            onClick={() => engine.closeMagneticLasso(true)}
            className="comic-btn comic-btn-pink w-full py-1 text-[10px]"
          >
            Magnet Cutout → Mask
          </button>
        </div>
      )}
    </aside>
  );
};
