import type { ToolId } from './types';

export interface ShortcutHandlers {
  openCommandPalette: () => void;
  closeModalsOrFocus: () => void;
  undo: () => void;
  redo: () => void;
  selectTool: (tool: ToolId) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fitToScreen: () => void;
  zoom100: () => void;
  toggleSplitBeforeAfter: () => void;
  toggleFullscreenFocus: () => void;
  selectAll: () => void;
  deselect: () => void;
  adjustBrushSize: (delta: number) => void;
  setSpacePanning: (active: boolean) => void;
  undoSelectionAnchor?: () => void;
  confirmSelectionPath?: () => void;
  toggleFreeTransform?: () => void;
  toggleRulers?: () => void;
  deleteSelectedAnchor?: () => boolean;
  saveProject?: () => void;
  saveProjectAs?: () => void;
  openProject?: () => void;
  openExportModal?: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

const TOOL_KEY_MAP: Record<string, ToolId> = {
  v: 'move',
  a: 'direct-select',
  p: 'vec-pen',
  u: 'vec-shape',
  t: 'type',
  c: 'crop',
  b: 'brush',
  e: 'eraser',
  s: 'clone-stamp',
  j: 'spot-heal',
  g: 'gradient',
  i: 'eyedropper',
  m: 'sel-rect',
  l: 'sel-lasso',
  q: 'sel-quick',
  w: 'sel-wand',
  h: 'hand',
  z: 'zoom',
};

/**
 * Attaches global Studio keyboard shortcuts (Cmd/Ctrl+K, Undo/Redo, tool hotkeys,
 * Space+drag pan, zoom controls, Split Before/After, Fullscreen Focus) and
 * returns a cleanup disposer.
 */
export function attachStudioShortcuts(handlers: ShortcutHandlers): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();

    // Always allow Cmd/Ctrl+K to toggle the Command Palette
    if (mod && key === 'k') {
      e.preventDefault();
      handlers.openCommandPalette();
      return;
    }

    // Always allow local Save (Cmd/Ctrl+S), Save As (Cmd/Ctrl+Shift+S), Open (Cmd/Ctrl+O), Export (Cmd/Ctrl+Shift+E)
    if (mod && key === 's') {
      e.preventDefault();
      if (e.shiftKey) {
        handlers.saveProjectAs?.();
      } else {
        handlers.saveProject?.();
      }
      return;
    }

    if (mod && key === 'o' && handlers.openProject) {
      e.preventDefault();
      handlers.openProject();
      return;
    }

    if (mod && e.shiftKey && key === 'e' && handlers.openExportModal) {
      e.preventDefault();
      handlers.openExportModal();
      return;
    }

    if (e.key === 'Escape') {
      handlers.closeModalsOrFocus();
      return;
    }

    if (isEditableElement(e.target)) return;

    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) handlers.redo();
      else handlers.undo();
      return;
    }

    if (mod && key === 'y') {
      e.preventDefault();
      handlers.redo();
      return;
    }

    if (mod && key === 'a') {
      e.preventDefault();
      handlers.selectAll();
      return;
    }

    if (mod && key === 'd') {
      e.preventDefault();
      handlers.deselect();
      return;
    }

    if (mod && key === 't' && handlers.toggleFreeTransform) {
      e.preventDefault();
      handlers.toggleFreeTransform();
      return;
    }

    if (mod && key === 'r' && handlers.toggleRulers) {
      e.preventDefault();
      handlers.toggleRulers();
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      handlers.setSpacePanning(true);
      return;
    }

    if (mod) return;

    if (key === '+' || key === '=') {
      e.preventDefault();
      handlers.zoomIn();
      return;
    }

    if (key === '-') {
      e.preventDefault();
      handlers.zoomOut();
      return;
    }

    if (key === '0') {
      e.preventDefault();
      handlers.fitToScreen();
      return;
    }

    if (key === '1') {
      e.preventDefault();
      handlers.zoom100();
      return;
    }

    if (e.key === '\\') {
      e.preventDefault();
      handlers.toggleSplitBeforeAfter();
      return;
    }

    if (key === 'f') {
      e.preventDefault();
      handlers.toggleFullscreenFocus();
      return;
    }

    if (e.key === '[') {
      handlers.adjustBrushSize(-6);
      return;
    }

    if (e.key === ']') {
      handlers.adjustBrushSize(6);
      return;
    }

    if ((e.key === 'Backspace' || e.key === 'Delete') && handlers.deleteSelectedAnchor) {
      if (handlers.deleteSelectedAnchor()) {
        e.preventDefault();
        return;
      }
    }

    if (e.key === 'Backspace' && handlers.undoSelectionAnchor) {
      e.preventDefault();
      handlers.undoSelectionAnchor();
      return;
    }

    if (e.key === 'Enter' && handlers.confirmSelectionPath) {
      handlers.confirmSelectionPath();
      return;
    }

    const mappedTool = TOOL_KEY_MAP[key];
    if (mappedTool) {
      handlers.selectTool(mappedTool);
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      handlers.setSpacePanning(false);
    }
  };

  const onBlur = () => {
    handlers.setSpacePanning(false);
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
  };
}
