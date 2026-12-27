import React, { useEffect, useRef } from 'react';
import { StudioEngine, useStudioSnapshot } from '@/lib/studio/engine';
import { attachStudioShortcuts } from '@/lib/studio/shortcuts';
import { usePendingImage } from '@/lib/usePendingImage';
import { CanvasViewport } from './CanvasViewport';
import { CommandPaletteModal } from './CommandPaletteModal';
import { ContextualActionBar } from './ContextualActionBar';
import { HistoryScrubberBar } from './HistoryScrubberBar';
import { NewDocumentModal, ResizeCanvasModal } from './io/NewDocumentModal';
import { ProExportModal } from './io/ProExportModal';
import { BlendIfModal } from './layers/BlendIfModal';
import { LeftToolDock } from './LeftToolDock';
import { RightInspectorDock } from './RightInspectorDock';
import { GradientEditorModal } from './brush/GradientEditorModal';
import { ColorRangeModal } from './selection/ColorRangeModal';
import { RefineEdgeModal } from './selection/RefineEdgeModal';
import { SelectionOptionsBar } from './selection/SelectionOptionsBar';
import { TopMenuBar } from './TopMenuBar';
import { LiquifyModal } from './transform/LiquifyModal';
import { MultiCropModal } from './superpowers/MultiCropModal';

export const StudioWorkspace: React.FC = () => {
  const engineRef = useRef<StudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new StudioEngine(true);
  }
  const engine = engineRef.current;
  const snap = useStudioSnapshot(engine);

  // Initialize WebGL2 + sample document on client mount (prevents SSR hydration mismatch)
  useEffect(() => {
    engine.mountClient();
    return () => {
      engine.dispose();
    };
  }, [engine]);

  // Accept pending image handoff from Home page
  usePendingImage((canvas, name) => {
    engine.addImageCanvasLayer(canvas, name);
  });

  // Attach global keyboard shortcuts (Cmd/Ctrl+K, Undo/Redo, Space+drag, zoom, tools)
  useEffect(() => {
    return attachStudioShortcuts({
      openCommandPalette: () => engine.setCommandPaletteOpen(!engine.getSnapshot().commandPaletteOpen),
      closeModalsOrFocus: () => {
        const s = engine.getSnapshot();
        if (s.proExportModalOpen) {
          engine.setProExportModalOpen(false);
        } else if (s.commandPaletteOpen) {
          engine.setCommandPaletteOpen(false);
        } else if (s.liquifyModalOpen) {
          engine.setLiquifyModalOpen(false);
        } else if (s.multiCropModalOpen) {
          engine.setMultiCropModalOpen(false);
        } else if (s.blendIfModalLayerId) {
          engine.openBlendIfModal(null);
        } else if (s.gradientModalOpen) {
          engine.setGradientModalOpen(false);
        } else if (s.refineEdgeModalOpen) {
          engine.setRefineEdgeModalOpen(false);
        } else if (s.colorRangeModalOpen) {
          engine.setColorRangeModalOpen(false);
        } else if (s.newDocModalOpen) {
          engine.setNewDocModalOpen(false);
        } else if (s.resizeCanvasModalOpen) {
          engine.setResizeCanvasModalOpen(false);
        } else if (s.freeTransformActive) {
          engine.cancelFreeTransform();
        } else if (s.selectionTransform?.active) {
          engine.cancelSelectionTransform();
        } else if (s.inlineTextEditLayerId) {
          engine.stopInlineTextEdit();
        } else if (s.penDraftPath) {
          engine.clearPenDraftPath();
        } else if (s.magneticAnchors.length > 0) {
          engine.cancelMagneticLasso();
        } else if (s.cropDraft) {
          engine.cancelCrop();
        } else if (s.fullscreenFocus) {
          engine.setFullscreenFocus(false);
        }
      },
      undo: () => engine.undo(),
      redo: () => engine.redo(),
      selectTool: (tool) => engine.selectTool(tool),
      zoomIn: () => engine.zoomStep('in'),
      zoomOut: () => engine.zoomStep('out'),
      fitToScreen: () => engine.fitToViewport(),
      zoom100: () => engine.setZoom(1),
      toggleSplitBeforeAfter: () => engine.toggleSplitBeforeAfter(),
      toggleFullscreenFocus: () => engine.setFullscreenFocus(!engine.getSnapshot().fullscreenFocus),
      selectAll: () => engine.selectAll(),
      deselect: () => engine.clearSelection(),
      adjustBrushSize: (delta) => {
        const s = engine.getSnapshot();
        if (s.activeTool === 'sel-quick') {
          engine.setQuickBrushSize(s.quickBrushSize + delta);
        } else if (s.activeTool === 'mask-paint') {
          engine.setMaskBrushSize(s.maskBrushSize + delta);
        } else {
          engine.updateBrushSettings({ size: s.brush.size + delta });
        }
      },
      setSpacePanning: (active) => engine.setSpacePanning(active),
      undoSelectionAnchor: () => engine.undoLastSelectionAnchor(),
      confirmSelectionPath: () => {
        if (engine.getSnapshot().freeTransformActive) {
          engine.commitFreeTransform();
        } else if (engine.getSnapshot().penDraftPath) {
          engine.commitPenDraftAsVectorLayer('both');
        } else {
          engine.confirmActiveSelectionPath();
        }
      },
      toggleFreeTransform: () => engine.toggleFreeTransform(),
      toggleRulers: () => engine.toggleRulers(),
      deleteSelectedAnchor: () => engine.deleteSelectedAnchorFromActivePath(),
      saveProject: () => void engine.saveProjectPig({ saveAs: false }),
      saveProjectAs: () => void engine.saveProjectPig({ saveAs: true }),
      openProject: () => void engine.openLocalProjectPicker(),
      openExportModal: () => engine.setProExportModalOpen(true),
    });
  }, [engine]);

  const shellClasses = snap.fullscreenFocus
    ? 'fixed inset-0 z-50 flex flex-col gap-3 overflow-y-auto bg-[#FFF9F2] p-2.5 sm:p-4'
    : 'min-w-0 max-w-full space-y-3';

  return (
    <div
      data-studio-workspace
      data-workspace-mode={snap.workspaceMode}
      data-fullscreen-focus={snap.fullscreenFocus ? 'true' : 'false'}
      className={shellClasses}
    >
      {/* Top Action, Mode, Split Curtain & Export Bar */}
      <TopMenuBar engine={engine} snap={snap} />

      {/* Main 3-Pane Responsive Studio Grid */}
      <div className="grid min-w-0 max-w-full items-start gap-3 lg:grid-cols-12">
        {/* Left Tool Dock */}
        <LeftToolDock engine={engine} snap={snap} />

        {/* Center Stage: Selection Options Bar + Canvas Viewport + Floating Contextual Bar + History Scrubber */}
        <div className="comic-card order-1 flex min-w-0 max-w-full flex-col gap-2.5 bg-white p-2.5 sm:p-3 lg:order-2 lg:col-span-6">
          <SelectionOptionsBar engine={engine} snap={snap} />
          <CanvasViewport engine={engine} snap={snap} />
          <ContextualActionBar engine={engine} snap={snap} />
          <HistoryScrubberBar engine={engine} snap={snap} />
        </div>

        {/* Right Collapsible Tabbed Inspector Dock */}
        <RightInspectorDock engine={engine} snap={snap} />
      </div>

      {/* Modals */}
      <CommandPaletteModal engine={engine} snap={snap} />
      <NewDocumentModal engine={engine} snap={snap} />
      <ResizeCanvasModal engine={engine} snap={snap} />
      <BlendIfModal engine={engine} snap={snap} />
      <GradientEditorModal engine={engine} snap={snap} />
      <ColorRangeModal engine={engine} snap={snap} />
      <RefineEdgeModal engine={engine} snap={snap} />
      <LiquifyModal engine={engine} snap={snap} />
      <MultiCropModal engine={engine} snap={snap} />
      <ProExportModal engine={engine} snap={snap} />
    </div>
  );
};
