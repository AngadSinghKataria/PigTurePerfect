import React from 'react';
import {
  Download,
  FilePlus2,
  FolderOpen,
  Grid,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Redo2,
  Ruler,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
  Undo2,
  Upload,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';

interface TopMenuBarProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const TopMenuBar: React.FC<TopMenuBarProps> = ({ engine, snap }) => {
  const isPro = snap.workspaceMode === 'pro';

  return (
    <div
      data-studio-topbar
      className="comic-card flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 bg-white p-2.5 sm:p-3"
    >
      {/* Left Cluster: Document, Photo, Undo/Redo, Command Palette */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => engine.setNewDocModalOpen(true)}
          className="comic-btn comic-btn-yellow px-2.5 py-1.5 text-xs"
          title="Create a new canvas (Social, Print 300 DPI, 1080p, 4K UHD, or Match Photo)"
          data-studio-new-doc
        >
          <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
          <span>New Canvas</span>
        </button>

        <label className="comic-btn comic-btn-primary cursor-pointer px-2.5 py-1.5 text-xs">
          <Upload className="h-3.5 w-3.5 shrink-0" />
          <span>Add Photo</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void engine.addImageFileLayer(f);
              e.target.value = '';
            }}
          />
        </label>

        <button
          type="button"
          onClick={() => engine.setResizeCanvasModalOpen(true)}
          className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] px-2 py-1 text-[11px] font-extrabold text-[#3B1F16] hover:bg-[#FFD23F]"
          title="Click to resize canvas or change DPI"
          data-studio-doc-size
        >
          {snap.doc.width}×{snap.doc.height}
          {snap.doc.dpi >= 150 ? ` • ${snap.doc.dpi} DPI` : ''}
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => engine.undo()}
            disabled={!snap.canUndo}
            className="comic-btn comic-btn-white px-2 py-1.5 text-xs"
            title="Undo (Cmd/Ctrl+Z)"
            aria-label="Undo"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => engine.redo()}
            disabled={!snap.canRedo}
            className="comic-btn comic-btn-white px-2 py-1.5 text-xs"
            title="Redo (Cmd/Ctrl+Shift+Z)"
            aria-label="Redo"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => engine.setCommandPaletteOpen(true)}
          className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs"
          title="Search any tool or action in plain English (Cmd/Ctrl+K)"
          data-studio-command-trigger
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-[#FF5470]" />
          <span className="hidden sm:inline">Quick Search</span>
          <kbd className="rounded border border-[#3B1F16]/30 bg-[#FFF9F2] px-1 text-[10px] font-extrabold">
            ⌘K
          </kbd>
        </button>
      </div>

      {/* Center/Right Cluster: Simple/Pro, Split Curtain, Grid, Focus, Project & Export */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {/* Simple vs Pro Workspace Segmented Switch */}
        <div
          role="group"
          aria-label="Workspace mode"
          className="inline-flex rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-0.5"
          data-studio-mode-switch
        >
          <button
            type="button"
            onClick={() => engine.setWorkspaceMode('simple')}
            className={`rounded-lg px-2 py-1 text-[11px] font-extrabold transition-colors ${
              !isPro ? 'bg-[#FFD23F] text-[#3B1F16]' : 'text-[#5C3629] hover:bg-white'
            }`}
            data-mode-btn="simple"
          >
            Simple
          </button>
          <button
            type="button"
            onClick={() => engine.setWorkspaceMode('pro')}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-extrabold transition-colors ${
              isPro ? 'bg-[#FF5470] text-white' : 'text-[#5C3629] hover:bg-white'
            }`}
            data-mode-btn="pro"
          >
            <Sparkles className="h-3 w-3" /> Pro
          </button>
        </div>

        <button
          type="button"
          onClick={() => engine.toggleSplitBeforeAfter()}
          className={`comic-btn px-2.5 py-1.5 text-xs ${
            snap.splitBeforeAfter.enabled ? 'comic-btn-yellow' : 'comic-btn-white'
          }`}
          title="Drag a live curtain to compare Before vs After (\)"
          data-studio-split-toggle
        >
          <SplitSquareHorizontal className="h-3.5 w-3.5 shrink-0" />
          <span>{snap.splitBeforeAfter.enabled ? 'Split ON' : 'Before/After'}</span>
        </button>

        <button
          type="button"
          onClick={() => engine.toggleRulers()}
          data-studio-rulers-toggle
          className={`comic-btn px-2 py-1.5 text-xs ${snap.showRulers ? 'comic-btn-yellow' : 'comic-btn-white'}`}
          title="Toggle top & left Rulers and drag out Guides (Cmd/Ctrl+R)"
        >
          <Ruler className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">Rulers</span>
        </button>

        <button
          type="button"
          onClick={() => engine.toggleGrid()}
          className={`comic-btn px-2 py-1.5 text-xs ${snap.showGrid ? 'comic-btn-sky' : 'comic-btn-white'}`}
          title="Toggle helper alignment grid"
        >
          <Grid className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">Grid</span>
        </button>

        <button
          type="button"
          onClick={() => engine.setMultiCropModalOpen(true)}
          data-studio-safezones-btn
          className={`comic-btn px-2 py-1.5 text-xs ${
            snap.doc.safeZoneOverlay !== 'none' ? 'comic-btn-green' : 'comic-btn-white'
          }`}
          title="Preview Social & Print Safe-Zones (9:16, 4:5, 1:1, 16:9, Print Bleed) & 1-Click Multi-Crop ZIP Pack"
        >
          <LayoutGrid
            className={`h-3.5 w-3.5 shrink-0 ${
              snap.doc.safeZoneOverlay !== 'none' ? '' : 'text-[#FF5470]'
            }`}
          />
          <span className="hidden sm:inline">Safe Zones</span>
        </button>

        <button
          type="button"
          onClick={() => engine.setFullscreenFocus(!snap.fullscreenFocus)}
          className={`comic-btn px-2.5 py-1.5 text-xs ${
            snap.fullscreenFocus ? 'comic-btn-primary' : 'comic-btn-white'
          }`}
          title="Toggle Fullscreen Focus mode (F or Esc to exit)"
          data-studio-focus-toggle
        >
          {snap.fullscreenFocus ? (
            <>
              <Minimize2 className="h-3.5 w-3.5 shrink-0" />
              <span>Exit Fullscreen (Esc)</span>
            </>
          ) : (
            <>
              <Maximize2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Focus</span>
            </>
          )}
        </button>

        {/* Project Save/Open */}
        {isPro && (
          <>
            <button
              type="button"
              onClick={() => engine.saveProjectJson()}
              className="comic-btn comic-btn-white px-2 py-1.5 text-xs"
              title="Save editable project (.pigture.json)"
            >
              <Save className="h-3.5 w-3.5" />
            </button>
            <label
              className="comic-btn comic-btn-white cursor-pointer px-2 py-1.5 text-xs"
              title="Open saved .pigture.json project"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void engine.loadProjectJson(f);
                  e.target.value = '';
                }}
              />
            </label>
          </>
        )}

        {/* Quick Export Buttons */}
        <div className="flex flex-wrap items-center gap-1">
          {(['png', 'jpeg', 'psd'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => void engine.exportFormat(fmt)}
              className={`comic-btn px-2 py-1.5 text-[11px] uppercase ${
                fmt === 'png'
                  ? 'comic-btn-green'
                  : fmt === 'psd'
                    ? 'comic-btn-yellow'
                    : 'comic-btn-white'
              }`}
              title={`Save ${fmt.toUpperCase()} (${snap.doc.width}×${snap.doc.height}px)`}
            >
              <Download className="h-3 w-3 shrink-0" />
              <span>{fmt === 'jpeg' ? 'JPG' : fmt}</span>
            </button>
          ))}
          {isPro &&
            (['webp', 'tiff', 'pdf'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => void engine.exportFormat(fmt)}
                className="comic-btn comic-btn-white px-2 py-1.5 text-[11px] uppercase"
                title={`Export ${fmt.toUpperCase()}`}
              >
                {fmt}
              </button>
            ))}
          {!isPro && (
            <details className="relative">
              <summary className="comic-btn comic-btn-white list-none px-2 py-1.5 text-[11px]">
                <SlidersHorizontal className="h-3 w-3" /> More
              </summary>
              <div className="absolute right-0 z-30 mt-1.5 w-44 rounded-2xl border-2 border-[#3B1F16] bg-white p-2 shadow-[4px_4px_0_#3B1F16]">
                <div className="flex flex-col gap-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => void engine.exportFormat('webp')}
                    className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                  >
                    Export WebP
                  </button>
                  <button
                    type="button"
                    onClick={() => void engine.exportFormat('tiff')}
                    className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                  >
                    Export Print TIFF
                  </button>
                  <button
                    type="button"
                    onClick={() => void engine.exportFormat('pdf')}
                    className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                  >
                    Export PDF Page
                  </button>
                  <hr className="border-[#3B1F16]/15" />
                  <button
                    type="button"
                    onClick={() => engine.saveProjectJson()}
                    className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                  >
                    Save Project (.json)
                  </button>
                  <label className="cursor-pointer rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]">
                    Open Project (.json)
                    <input
                      type="file"
                      accept=".json"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void engine.loadProjectJson(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
            </details>
          )}
        </div>
      </div>
    </div>
  );
};
