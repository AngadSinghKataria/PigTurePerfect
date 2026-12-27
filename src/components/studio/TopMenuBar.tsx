import React, { useRef } from 'react';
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
import { isOpenFilePickerSupported } from '@/lib/studio/io/pigArchive';

interface TopMenuBarProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const TopMenuBar: React.FC<TopMenuBarProps> = ({ engine, snap }) => {
  const isPro = snap.workspaceMode === 'pro';
  const openInputRef = useRef<HTMLInputElement>(null);

  const handleOpenClick = () => {
    if (isOpenFilePickerSupported()) {
      void engine.openLocalProjectPicker();
    } else {
      openInputRef.current?.click();
    }
  };

  return (
    <div
      data-studio-topbar
      className="comic-card flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 bg-white p-2.5 sm:p-3"
    >
      {/* Hidden universal file input for .pig, .pigture.json, .psd & image open */}
      <input
        ref={openInputRef}
        type="file"
        accept=".pig,.json,.psd,.psb,image/*"
        data-studio-open-input
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void engine.openStudioFile(f, null);
          e.target.value = '';
        }}
      />

      {/* Left Cluster: Document, Photo, Local Save/Open, Undo/Redo, Command Palette */}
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
            accept="image/*,.psd,.psb,.pig,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void engine.openStudioFile(f, null);
              e.target.value = '';
            }}
          />
        </label>

        {/* Prominent Local Client-Side Save & Open Project (.pig / .pigture.json / .psd) */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void engine.saveProjectPig({ saveAs: false })}
            disabled={snap.ioBusy}
            data-studio-save-project
            className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs"
            title={
              snap.hasLinkedFileHandle && snap.linkedFileName
                ? `Quick-save changes to ${snap.linkedFileName} (Cmd/Ctrl+S)`
                : 'Save editable project locally (.pig • Cmd/Ctrl+S)'
            }
          >
            <Save className="h-3.5 w-3.5 shrink-0 text-[#FF5470]" />
            <span>{snap.hasLinkedFileHandle ? 'Save' : 'Save .pig'}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenClick}
            disabled={snap.ioBusy}
            data-studio-open-project
            className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs"
            title="Open local project (.pig / .pigture.json), layered Photoshop .psd, or photo (Cmd/Ctrl+O)"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#3B1F16]" />
            <span>Open</span>
          </button>
        </div>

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

      {/* Center/Right Cluster: Simple/Pro, Split Curtain, Rulers, Grid, Focus & Pro Export */}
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

        {/* Quick PNG + Unified Pro Export Dialog + More Formats Menu */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => void engine.exportFormat('png')}
            data-studio-quick-png
            className="comic-btn comic-btn-white px-2 py-1.5 text-[11px]"
            title={`1-click Quick PNG (${snap.doc.width}×${snap.doc.height}px)`}
          >
            <Download className="h-3 w-3 shrink-0" />
            <span>Quick PNG</span>
          </button>

          <button
            type="button"
            onClick={() => engine.setProExportModalOpen(true, 'png')}
            data-studio-open-export
            className="comic-btn comic-btn-green px-2.5 py-1.5 text-xs"
            title="Export Image with live preview, Target File Size (KB/MB), Layered PSD & .pig archive (Cmd/Ctrl+Shift+E)"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>Export…</span>
          </button>

          <details className="relative">
            <summary className="comic-btn comic-btn-white list-none px-2 py-1.5 text-[11px]">
              <SlidersHorizontal className="h-3 w-3" />
              <span className="hidden sm:inline">More</span>
            </summary>
            <div className="absolute right-0 z-30 mt-1.5 w-52 rounded-2xl border-2 border-[#3B1F16] bg-white p-2 shadow-[4px_4px_0_#3B1F16]">
              <div className="flex flex-col gap-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => void engine.saveProjectPig({ saveAs: true })}
                  className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                >
                  Save Project As… (.pig)
                </button>
                <button
                  type="button"
                  onClick={() => engine.saveProjectJson()}
                  className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                >
                  Save Legacy JSON (.pigture.json)
                </button>
                <button
                  type="button"
                  onClick={handleOpenClick}
                  className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                >
                  Open .pig / .psd / .json…
                </button>
                <hr className="border-[#3B1F16]/15" />
                <button
                  type="button"
                  onClick={() => void engine.exportFormat('psd')}
                  className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                >
                  Quick Export Layered PSD
                </button>
                <button
                  type="button"
                  onClick={() => void engine.exportFormat('jpeg')}
                  className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                >
                  Quick Export JPG
                </button>
                <button
                  type="button"
                  onClick={() => void engine.exportFormat('webp')}
                  className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                >
                  Quick Export WebP
                </button>
                <button
                  type="button"
                  onClick={() => void engine.exportFormat('tiff')}
                  className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                >
                  Quick Export Print TIFF
                </button>
                <button
                  type="button"
                  onClick={() => void engine.exportFormat('pdf')}
                  className="rounded-lg px-2 py-1 text-left hover:bg-[#FFF0F6]"
                >
                  Quick Export PDF Page
                </button>
              </div>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
};
