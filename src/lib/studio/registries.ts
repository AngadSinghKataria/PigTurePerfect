import type { AdjustmentConfig, InspectorTabId, SmartFilterKind, ToolId, WorkspaceMode } from './types';

export type ToolGroup = 'navigate' | 'transform' | 'select' | 'paint' | 'vector' | 'retouch';

export interface ToolDefinition {
  id: ToolId;
  label: string;         // Warm plain-English label (e.g. "Box Cutout")
  proLabel?: string;     // Optional pro synonym (e.g. "Rectangular Marquee")
  tooltip: string;
  shortcut?: string;     // Single key hint shown in dock (e.g. "V", "C")
  group: ToolGroup;
  icon:
    | 'move'
    | 'free-transform'
    | 'crop'
    | 'perspective'
    | 'liquify'
    | 'mask-paint'
    | 'sel-rect'
    | 'sel-ellipse'
    | 'sel-lasso'
    | 'sel-poly'
    | 'sel-magnetic'
    | 'sel-quick'
    | 'sel-pen'
    | 'sel-wand'
    | 'hand'
    | 'zoom'
    | 'brush'
    | 'eraser'
    | 'clone'
    | 'heal'
    | 'dodge'
    | 'smudge'
    | 'bucket'
    | 'gradient'
    | 'shape'
    | 'text'
    | 'direct-select'
    | 'eyedropper'
    | 'sparkles';
  cursor?: string;
  proOnly?: boolean;
  order: number;
}

export interface CommandContext {
  executeBuiltin: (actionId: string, payload?: unknown) => void;
}

export interface CommandDefinition {
  id: string;
  label: string;          // Plain-English command title
  subtitle?: string;      // Friendly hint / Photoshop term
  category: 'Document' | 'Layers' | 'Cutout & Mask' | 'View' | 'Export' | 'Tools' | 'Looks';
  keywords: string[];     // Plain English + PS terms for fuzzy search
  shortcut?: string;
  proOnly?: boolean;
  run?: (ctx: CommandContext) => void;
}

export interface AdjustmentDefinition {
  type: AdjustmentConfig['type'];
  label: string;
  proLabel?: string;
  description: string;
  category: 'Light' | 'Color' | 'Creative';
  createDefault: () => AdjustmentConfig;
  order: number;
}

export interface FilterDefinition {
  kind: SmartFilterKind;
  label: string;
  description: string;
  category: 'Blur' | 'Sharpen' | 'Stylize' | 'Distort' | 'Noise';
  defaultParams: Record<string, number | string | boolean>;
  order: number;
}

export interface InspectorPanelDefinition {
  id: InspectorTabId;
  label: string;
  shortLabel: string;
  description: string;
  proOnly?: boolean;
  order: number;
}

class ToolRegistry {
  private items = new Map<ToolId, ToolDefinition>();

  register(def: ToolDefinition): void {
    this.items.set(def.id, def);
  }

  get(id: ToolId): ToolDefinition | undefined {
    return this.items.get(id);
  }

  list(mode: WorkspaceMode = 'pro'): ToolDefinition[] {
    return Array.from(this.items.values())
      .filter((t) => mode === 'pro' || !t.proOnly)
      .sort((a, b) => a.order - b.order);
  }

  listByGroup(mode: WorkspaceMode = 'pro'): Record<ToolGroup, ToolDefinition[]> {
    const out: Record<ToolGroup, ToolDefinition[]> = {
      navigate: [],
      transform: [],
      select: [],
      paint: [],
      vector: [],
      retouch: [],
    };
    for (const item of this.list(mode)) {
      out[item.group].push(item);
    }
    return out;
  }
}

class CommandRegistry {
  private items = new Map<string, CommandDefinition>();

  register(def: CommandDefinition): void {
    this.items.set(def.id, def);
  }

  get(id: string): CommandDefinition | undefined {
    return this.items.get(id);
  }

  list(mode: WorkspaceMode = 'pro'): CommandDefinition[] {
    return Array.from(this.items.values()).filter((c) => mode === 'pro' || !c.proOnly);
  }

  /**
   * Fuzzy command search scoring exact substring matches, word-prefix matches,
   * and ordered subsequence characters across label, subtitle, category, and keywords.
   */
  search(query: string, mode: WorkspaceMode = 'pro'): CommandDefinition[] {
    const all = this.list(mode);
    const q = query.trim().toLowerCase();
    if (!q) return all;

    const terms = q.split(/\s+/).filter(Boolean);
    const scored: Array<{ item: CommandDefinition; score: number }> = [];

    for (const item of all) {
      const label = item.label.toLowerCase();
      const subtitle = (item.subtitle ?? '').toLowerCase();
      const cat = item.category.toLowerCase();
      const kw = item.keywords.join(' ').toLowerCase();
      const haystack = `${label} ${subtitle} ${cat} ${kw}`;

      let total = 0;
      let matchedAll = true;
      for (const term of terms) {
        let s = 0;
        if (label === term) s = 120;
        else if (label.startsWith(term)) s = 95;
        else if (label.includes(term)) s = 75;
        else if (kw.includes(term)) s = 60;
        else if (subtitle.includes(term) || cat.includes(term)) s = 45;
        else {
          // Ordered subsequence fuzzy match
          let hi = 0;
          let ti = 0;
          let streak = 0;
          let maxStreak = 0;
          while (hi < haystack.length && ti < term.length) {
            if (haystack[hi] === term[ti]) {
              ti++;
              streak++;
              if (streak > maxStreak) maxStreak = streak;
            } else {
              streak = 0;
            }
            hi++;
          }
          if (ti === term.length) {
            s = 15 + maxStreak * 6;
          }
        }
        if (s === 0) {
          matchedAll = false;
          break;
        }
        total += s;
      }

      if (matchedAll) {
        scored.push({ item, score: total });
      }
    }

    return scored.sort((a, b) => b.score - a.score).map((x) => x.item);
  }
}

class AdjustmentRegistry {
  private items = new Map<AdjustmentConfig['type'], AdjustmentDefinition>();

  register(def: AdjustmentDefinition): void {
    this.items.set(def.type, def);
  }

  get(type: AdjustmentConfig['type']): AdjustmentDefinition | undefined {
    return this.items.get(type);
  }

  list(): AdjustmentDefinition[] {
    return Array.from(this.items.values()).sort((a, b) => a.order - b.order);
  }
}

class FilterRegistry {
  private items = new Map<SmartFilterKind, FilterDefinition>();

  register(def: FilterDefinition): void {
    this.items.set(def.kind, def);
  }

  get(kind: SmartFilterKind): FilterDefinition | undefined {
    return this.items.get(kind);
  }

  list(): FilterDefinition[] {
    return Array.from(this.items.values()).sort((a, b) => a.order - b.order);
  }
}

class PanelRegistry {
  private items = new Map<InspectorTabId, InspectorPanelDefinition>();

  register(def: InspectorPanelDefinition): void {
    this.items.set(def.id, def);
  }

  get(id: InspectorTabId): InspectorPanelDefinition | undefined {
    return this.items.get(id);
  }

  list(mode: WorkspaceMode = 'pro'): InspectorPanelDefinition[] {
    return Array.from(this.items.values())
      .filter((p) => mode === 'pro' || !p.proOnly)
      .sort((a, b) => a.order - b.order);
  }
}

export const toolRegistry = new ToolRegistry();
export const commandRegistry = new CommandRegistry();
export const adjustmentRegistry = new AdjustmentRegistry();
export const filterRegistry = new FilterRegistry();
export const panelRegistry = new PanelRegistry();

let defaultsRegistered = false;

export function registerPhase1Defaults(): void {
  if (defaultsRegistered) return;
  defaultsRegistered = true;

  // --- Built-in Phase 1 Tools ---
  const builtinTools: ToolDefinition[] = [
    {
      id: 'move',
      label: 'Move',
      proLabel: 'Move Tool',
      tooltip: 'Drag & position the selected layer with Magnetic Smart Guides (V)',
      shortcut: 'V',
      group: 'transform',
      icon: 'move',
      cursor: 'move',
      order: 10,
    },
    {
      id: 'free-transform',
      label: 'Transform',
      proLabel: 'Free Transform (⌘T)',
      tooltip: 'Resize, spin, pivot, flip, skew, or free-distort the active layer (Cmd/Ctrl+T)',
      shortcut: '⌘T',
      group: 'transform',
      icon: 'free-transform',
      cursor: 'default',
      order: 11,
    },
    {
      id: 'direct-select',
      label: 'Edit Points',
      proLabel: 'Direct Selection (A)',
      tooltip: 'Drag individual Bezier anchors & curve handles live on canvas (A)',
      shortcut: 'A',
      group: 'vector',
      icon: 'direct-select',
      cursor: 'default',
      order: 12,
    },
    {
      id: 'vec-pen',
      label: 'Bezier Pen',
      proLabel: 'Cubic Bezier Pen Tool (P)',
      tooltip: 'Click for corners, click-drag for smooth curves, Alt-drag to break handles (P)',
      shortcut: 'P',
      group: 'vector',
      icon: 'sel-pen',
      cursor: 'crosshair',
      order: 14,
    },
    {
      id: 'vec-shape',
      label: 'Shapes',
      proLabel: 'Vector Shape Tool (U)',
      tooltip: 'Draw parametric shapes: Rect, Ellipse, Polygon, Star, Arrow, Bubble, Heart & Pig Stickers (U)',
      shortcut: 'U',
      group: 'vector',
      icon: 'shape',
      cursor: 'crosshair',
      order: 16,
    },
    {
      id: 'type',
      label: 'Type Text',
      proLabel: 'Pro Type Tool (T)',
      tooltip: 'Click canvas to add or edit multiline warped & on-path typography (T)',
      shortcut: 'T',
      group: 'vector',
      icon: 'text',
      cursor: 'text',
      order: 18,
    },
    {
      id: 'crop',
      label: 'Crop & Tilt',
      proLabel: 'Crop & Straighten',
      tooltip: 'Trim your canvas or straighten a tilted photo (C)',
      shortcut: 'C',
      group: 'transform',
      icon: 'crop',
      cursor: 'crosshair',
      order: 20,
    },
    {
      id: 'perspective',
      label: 'Warp & 3D',
      proLabel: 'Perspective & Mesh Warp',
      tooltip: '4-corner 3D Tilt or 3×3 / 4×4 curvy Mesh Warp with 1-click presets',
      group: 'transform',
      icon: 'perspective',
      cursor: 'crosshair',
      order: 30,
    },
    {
      id: 'liquify',
      label: 'Liquify',
      proLabel: 'GPU Liquify Studio',
      tooltip: 'Push, twirl, shrink, pop/bloat & freeze-mask pixels live at 60fps',
      group: 'transform',
      icon: 'liquify',
      cursor: 'crosshair',
      order: 31,
    },
    {
      id: 'brush',
      label: 'Paint Brush',
      proLabel: 'Pro Pressure & Symmetry Brush',
      tooltip: 'Paint smooth pressure & symmetry strokes onto tiled paint layers (B)',
      shortcut: 'B',
      group: 'paint',
      icon: 'brush',
      cursor: 'none',
      order: 32,
    },
    {
      id: 'eraser',
      label: 'Eraser',
      proLabel: 'Brush Eraser',
      tooltip: 'Erase smoothly using any brush preset, symmetry & wrap mode (E)',
      shortcut: 'E',
      group: 'paint',
      icon: 'eraser',
      cursor: 'none',
      order: 34,
    },
    {
      id: 'clone-stamp',
      label: 'Clone Stamp',
      proLabel: 'Clone Stamp Tool',
      tooltip: 'Alt+Click to pick a spot, then paint a copy of it anywhere (S)',
      shortcut: 'S',
      group: 'retouch',
      icon: 'clone',
      cursor: 'none',
      order: 35,
    },
    {
      id: 'spot-heal',
      label: 'Spot Heal',
      proLabel: 'Spot Healing & Healing Brush',
      tooltip: 'Tap blemishes or dust to blend them away seamlessly (J)',
      shortcut: 'J',
      group: 'retouch',
      icon: 'heal',
      cursor: 'none',
      order: 36,
    },
    {
      id: 'dodge-burn',
      label: 'Light & Pop',
      proLabel: 'Dodge / Burn / Sponge',
      tooltip: 'Brighten, darken, or boost color richness in Shadows, Midtones, or Highlights',
      group: 'retouch',
      icon: 'dodge',
      cursor: 'none',
      proOnly: true,
      order: 37,
    },
    {
      id: 'smudge-blur',
      label: 'Smudge',
      proLabel: 'Smudge / Blur / Sharpen',
      tooltip: 'Push wet paint around, soften rough edges, or crisp up details',
      group: 'retouch',
      icon: 'smudge',
      cursor: 'none',
      proOnly: true,
      order: 38,
    },
    {
      id: 'paint-bucket',
      label: 'Paint Bucket',
      proLabel: 'Flood Fill Bucket',
      tooltip: 'Click any matching color area to splash it with your brush color',
      group: 'paint',
      icon: 'bucket',
      cursor: 'crosshair',
      order: 38.5,
    },
    {
      id: 'gradient',
      label: 'Gradient',
      proLabel: 'Multi-Stop Gradient Tool',
      tooltip: 'Drag across the canvas to blend smooth multi-color gradients (G)',
      shortcut: 'G',
      group: 'paint',
      icon: 'gradient',
      cursor: 'crosshair',
      order: 39,
    },
    {
      id: 'eyedropper',
      label: 'Pick Color',
      proLabel: 'Eyedropper Loupe',
      tooltip: 'Hover & click with magnified color loupe to sample any canvas color (I)',
      shortcut: 'I',
      group: 'paint',
      icon: 'eyedropper',
      cursor: 'crosshair',
      order: 39.5,
    },
    {
      id: 'mask-paint',
      label: 'Hide Brush',
      proLabel: 'Mask Brush',
      tooltip: 'Paint softly to hide or bring back parts of a layer',
      group: 'paint',
      icon: 'mask-paint',
      cursor: 'crosshair',
      order: 40,
    },
    {
      id: 'sel-rect',
      label: 'Box Cutout',
      proLabel: 'Rectangular Marquee',
      tooltip: 'Select a rectangular area (M)',
      shortcut: 'M',
      group: 'select',
      icon: 'sel-rect',
      cursor: 'crosshair',
      order: 50,
    },
    {
      id: 'sel-ellipse',
      label: 'Oval Cutout',
      proLabel: 'Elliptical Marquee',
      tooltip: 'Select a circle or oval area',
      group: 'select',
      icon: 'sel-ellipse',
      cursor: 'crosshair',
      order: 60,
    },
    {
      id: 'sel-lasso',
      label: 'Free Lasso',
      proLabel: 'Lasso Tool',
      tooltip: 'Draw freely around anything to select it (L)',
      shortcut: 'L',
      group: 'select',
      icon: 'sel-lasso',
      cursor: 'crosshair',
      order: 70,
    },
    {
      id: 'sel-poly',
      label: 'Shape Cutout',
      proLabel: 'Polygonal Lasso',
      tooltip: 'Click corners to trace a crisp straight-edge cutout',
      group: 'select',
      icon: 'sel-poly',
      cursor: 'crosshair',
      proOnly: true,
      order: 80,
    },
    {
      id: 'sel-magnetic',
      label: 'Magnet Lasso',
      proLabel: 'Magnetic Lasso',
      tooltip: 'Snaps along crisp edges as you trace — click to drop pins, Backspace to undo',
      group: 'select',
      icon: 'sel-magnetic',
      cursor: 'crosshair',
      proOnly: true,
      order: 84,
    },
    {
      id: 'sel-quick',
      label: 'Quick Brush',
      proLabel: 'Quick Select Brush',
      tooltip: 'Paint right over an object to auto-grow a neat cutout (Q)',
      shortcut: 'Q',
      group: 'select',
      icon: 'sel-quick',
      cursor: 'crosshair',
      order: 88,
    },
    {
      id: 'sel-pen',
      label: 'Curve Cutout',
      proLabel: 'Bezier Path Cutout',
      tooltip: 'Click points to trace smooth curved cutouts',
      group: 'select',
      icon: 'sel-pen',
      cursor: 'crosshair',
      proOnly: true,
      order: 90,
    },
    {
      id: 'sel-wand',
      label: 'Magic Wand',
      proLabel: 'Magic Wand Selection',
      tooltip: 'Click any color to pick matching areas instantly (W)',
      shortcut: 'W',
      group: 'select',
      icon: 'sel-wand',
      cursor: 'crosshair',
      order: 100,
    },
    {
      id: 'hand',
      label: 'Pan Hand',
      proLabel: 'Hand Tool',
      tooltip: 'Drag to slide around a zoomed-in canvas (H or hold Space)',
      shortcut: 'H',
      group: 'navigate',
      icon: 'hand',
      cursor: 'grab',
      proOnly: true,
      order: 110,
    },
    {
      id: 'zoom',
      label: 'Zoom Glass',
      proLabel: 'Zoom Tool',
      tooltip: 'Click to zoom in, Alt+Click to zoom out (Z)',
      shortcut: 'Z',
      group: 'navigate',
      icon: 'zoom',
      cursor: 'zoom-in',
      proOnly: true,
      order: 120,
    },
  ];
  builtinTools.forEach((t) => toolRegistry.register(t));

  // --- Built-in Inspector Panels ---
  panelRegistry.register({
    id: 'layers',
    label: 'Layers & Style',
    shortLabel: 'Layers',
    description: 'Stack photos, text, shapes, masks, and glow-ups',
    order: 10,
  });
  panelRegistry.register({
    id: 'brush',
    label: 'Brush & Retouch',
    shortLabel: 'Brush',
    description: '8 brush presets, pressure, jitter, symmetry, retouch, bucket & gradients',
    order: 12,
  });
  panelRegistry.register({
    id: 'wrap',
    label: '3×3 Wrap Paint',
    shortLabel: 'Wrap',
    description: 'Live 3×3 / Half-Drop / Brick seamless tile painting, seam score & auto-repair',
    order: 13,
  });
  panelRegistry.register({
    id: 'vector',
    label: 'Shapes & Bezier Pen',
    shortLabel: 'Vector',
    description: 'Parametric shapes, gradients, strokes, SVG import, Bezier anchors & path booleans',
    order: 14,
  });
  panelRegistry.register({
    id: 'text',
    label: 'Pro Typography',
    shortLabel: 'Type',
    description: 'Multiline fonts, custom TTF/OTF/WOFF upload, Text Warp, Text-on-Path & WCAG contrast',
    order: 16,
  });
  panelRegistry.register({
    id: 'guides',
    label: 'Rulers, Guides & Align',
    shortLabel: 'Guides',
    description: 'Rulers (px/%/in/cm), draggable guides, custom grid, smart snapping & Align/Distribute',
    order: 18,
  });
  panelRegistry.register({
    id: 'cutout',
    label: 'Cutout & Canvas',
    shortLabel: 'Cutout',
    description: 'Selection mode, feathering, wand tolerance, and canvas resize',
    order: 20,
  });
  panelRegistry.register({
    id: 'color-intel',
    label: 'Color Intel (Palette, Swap, CVD & WCAG)',
    shortLabel: 'Colors',
    description: '1-click palette extractor, live color replacement, colorblindness simulator & text WCAG checker',
    order: 24,
  });
  panelRegistry.register({
    id: 'macros',
    label: 'Macro Recipes & Batch Replay',
    shortLabel: 'Macros',
    description: 'Record edits into portable .pigrecipe.json files, replay or batch-apply to multiple photos',
    order: 26,
  });
  panelRegistry.register({
    id: 'looks',
    label: 'A/B/C Looks',
    shortLabel: 'Looks',
    description: 'Save up to 3 look snapshots and compare live with the curtain',
    order: 30,
  });

  // --- Built-in Phase 1 Adjustment ---
  adjustmentRegistry.register({
    type: 'basic-glow',
    label: 'Color Glow-Up',
    proLabel: 'Brightness / Contrast / HSL',
    description: 'Quick brightness, contrast, color pop, hue shift, and soft blur',
    category: 'Color',
    order: 10,
    createDefault: () => ({
      type: 'basic-glow',
      brightness: 105,
      contrast: 112,
      saturation: 115,
      hue: 0,
      blur: 0,
    }),
  });

  // --- Built-in Phase 1 Commands (for Cmd/Ctrl+K Command Palette) ---
  const builtinCommands: CommandDefinition[] = [
    {
      id: 'doc.new',
      label: 'New Canvas / Document Size',
      subtitle: 'Pick Social, Print 300 DPI, 1080p, 4K UHD, or Match Photo',
      category: 'Document',
      keywords: ['new', 'document', 'canvas', 'size', 'preset', '4k', 'social', 'print', '300 dpi', 'instagram', 'youtube'],
    },
    {
      id: 'doc.new-4k',
      label: 'Create 4K Ultra HD Canvas (3840×2160)',
      subtitle: 'Instant crisp 4K widescreen workspace',
      category: 'Document',
      keywords: ['4k', 'uhd', '3840', '2160', 'high res', 'new'],
    },
    {
      id: 'doc.resize',
      label: 'Resize Canvas / Image Size',
      subtitle: 'Change canvas dimensions with anchor or scale all layers',
      category: 'Document',
      keywords: ['resize', 'canvas size', 'image size', 'dimensions', 'width', 'height', 'dpi'],
    },
    {
      id: 'tool.crop',
      label: 'Crop & Straighten Canvas',
      subtitle: 'Trim edges or rotate to level a tilted horizon',
      category: 'Document',
      shortcut: 'C',
      keywords: ['crop', 'trim', 'straighten', 'rotate', 'horizon', 'aspect'],
    },
    {
      id: 'transform.free',
      label: 'Free Transform Layer (Resize, Spin, Skew, Distort)',
      subtitle: '8 handles, draggable pivot, 15° snap, Shift lock, Alt pivot, Cmd/Ctrl corner distort',
      category: 'Tools',
      shortcut: '⌘T',
      keywords: ['free transform', 'transform', 'resize', 'scale', 'rotate', 'spin', 'skew', 'distort', 'pivot', 'flip'],
    },
    {
      id: 'transform.perspective',
      label: '4-Corner 3D Tilt (Perspective Warp)',
      subtitle: 'Pin all 4 corners to bend a layer in 60fps GPU 3D perspective',
      category: 'Tools',
      keywords: ['perspective', '3d tilt', 'quad', 'corners', 'homography', 'warp'],
    },
    {
      id: 'transform.mesh-3x3',
      label: '3×3 Mesh Warp (Curvy Bend & Presets)',
      subtitle: '9 smooth Bezier knots + Arc, Flag, Cylinder, Bulge, Wave, Fish & Shell presets',
      category: 'Tools',
      keywords: ['mesh warp', 'warp', '3x3', 'arc', 'flag', 'cylinder', 'bulge', 'wave', 'fish', 'shell', 'bend', 'bezier'],
    },
    {
      id: 'transform.mesh-4x4',
      label: '4×4 Fine Mesh Warp (16 Control Knots)',
      subtitle: 'Extra-detailed 16-knot bicubic Coons-Bezier warp mesh',
      category: 'Tools',
      keywords: ['mesh warp', 'warp', '4x4', 'fine mesh', 'bezier', 'bend'],
    },
    {
      id: 'transform.liquify',
      label: 'Liquify Studio (Push, Twirl, Pop, Shrink & Freeze)',
      subtitle: 'Real-time 60fps GPU sculpting workspace with Freeze protection shield',
      category: 'Tools',
      keywords: ['liquify', 'push', 'warp', 'twirl', 'bloat', 'pucker', 'shrink', 'pop', 'freeze', 'reconstruct', 'sculpt'],
    },
    {
      id: 'transform.flip-h',
      label: 'Flip Layer Sideways (Horizontal)',
      subtitle: 'Mirror active layer left-to-right around its pivot',
      category: 'Layers',
      keywords: ['flip', 'mirror', 'horizontal', 'sideways', 'transform'],
    },
    {
      id: 'transform.flip-v',
      label: 'Flip Layer Upside Down (Vertical)',
      subtitle: 'Mirror active layer top-to-bottom around its pivot',
      category: 'Layers',
      keywords: ['flip', 'mirror', 'vertical', 'upside down', 'transform'],
    },
    {
      id: 'transform.rotate-90-cw',
      label: 'Rotate Layer 90° Clockwise',
      subtitle: 'Quick quarter-turn right around active pivot',
      category: 'Layers',
      keywords: ['rotate', '90', 'clockwise', 'cw', 'turn', 'spin'],
    },
    {
      id: 'transform.rotate-90-ccw',
      label: 'Rotate Layer 90° Counter-Clockwise',
      subtitle: 'Quick quarter-turn left around active pivot',
      category: 'Layers',
      keywords: ['rotate', '90', 'counter-clockwise', 'ccw', 'turn', 'spin'],
    },
    {
      id: 'layer.add-text',
      label: 'Add Text Layer',
      subtitle: 'Drop in bold comic titles or captions',
      category: 'Layers',
      keywords: ['text', 'type', 'title', 'caption', 'font', 'add'],
    },
    {
      id: 'layer.add-shape',
      label: 'Add Sticker Shape Layer',
      subtitle: 'Rect, circle, star, speech bubble, or piggy nose',
      category: 'Layers',
      keywords: ['shape', 'vector', 'sticker', 'star', 'circle', 'speech', 'pig'],
    },
    {
      id: 'layer.add-adjustment',
      label: 'Add Color Glow-Up Layer',
      subtitle: 'Non-destructive brightness, contrast, color pop & hue',
      category: 'Layers',
      keywords: ['adjustment', 'color', 'brightness', 'contrast', 'saturation', 'hue', 'filter', 'glow'],
    },
    {
      id: 'layer.add-fill',
      label: 'Add Pattern / Gradient Fill Layer',
      subtitle: 'Polka dots, stripes, solid color, or smooth gradient',
      category: 'Layers',
      keywords: ['pattern', 'fill', 'gradient', 'polka', 'stripes', 'background'],
    },
    {
      id: 'layer.add-raster',
      label: 'Add Blank Paint Layer',
      subtitle: 'Empty sparse 256×256 tiled layer for brushing',
      category: 'Layers',
      keywords: ['raster', 'paint', 'blank', 'empty', 'tile', 'layer'],
    },
    {
      id: 'layer.add-group',
      label: 'Add Layer Folder (Group)',
      subtitle: 'Organize layers in nested Pass Through or Normal groups',
      category: 'Layers',
      keywords: ['group', 'folder', 'nest', 'organize', 'pass through'],
    },
    {
      id: 'layer.toggle-clip',
      label: 'Toggle Clipping Mask (Clip to Layer Below)',
      subtitle: 'Keep this layer visible only inside the shape underneath (Alt+Click)',
      category: 'Layers',
      keywords: ['clip', 'clipping mask', 'alt click', 'inside', 'shape'],
    },
    {
      id: 'layer.blend-if',
      label: 'Fade Out Dark / Bright Pixels (Blend If)',
      subtitle: 'Smoothly hide shadows or highlights using This / Underlying sliders',
      category: 'Layers',
      keywords: ['blend if', 'fade', 'dark', 'bright', 'remove black', 'remove white', 'luminance'],
    },
    {
      id: 'layer.copy-style',
      label: 'Copy Layer Effects (fx)',
      subtitle: 'Copy shadows, glow, stroke, bevel & overlays to paste on another layer',
      category: 'Layers',
      keywords: ['copy', 'fx', 'style', 'drop shadow', 'stroke', 'glow'],
    },
    {
      id: 'layer.paste-style',
      label: 'Paste Layer Effects (fx)',
      subtitle: 'Apply previously copied Layer Effects to the selected layer',
      category: 'Layers',
      keywords: ['paste', 'fx', 'style', 'effects'],
    },
    {
      id: 'layer.clear-style',
      label: 'Clear Layer Effects (fx)',
      subtitle: 'Remove all live layer styles from the selected layer',
      category: 'Layers',
      keywords: ['clear', 'remove', 'fx', 'style', 'effects'],
    },
    {
      id: 'mask.add-reveal',
      label: 'Add Hide/Reveal Layer Mask',
      subtitle: 'Attach a non-destructive mask with live Feather & Density controls',
      category: 'Cutout & Mask',
      keywords: ['mask', 'add mask', 'reveal', 'hide', 'feather', 'density'],
    },
    {
      id: 'mask.toggle-enabled',
      label: 'Temporarily Disable / Enable Layer Mask',
      subtitle: 'Peek without the mask (Shift+Click mask thumbnail)',
      category: 'Cutout & Mask',
      keywords: ['disable', 'enable', 'toggle', 'mask', 'shift click'],
    },
    {
      id: 'layer.flatten',
      label: 'Merge All Layers (Flatten)',
      subtitle: 'Combine all visible layers into one crisp photo layer',
      category: 'Layers',
      keywords: ['flatten', 'merge', 'combine', 'collapse'],
    },
    {
      id: 'selection.subject',
      label: 'Magic Cutout (AI Select Subject)',
      subtitle: 'Automatically find and select the main subject on-device',
      category: 'Cutout & Mask',
      keywords: ['ai', 'subject', 'cutout', 'background', 'remove', 'magic', 'auto'],
    },
    {
      id: 'selection.all',
      label: 'Select Everything (Select All)',
      subtitle: 'Select the whole canvas',
      category: 'Cutout & Mask',
      shortcut: '⌘A',
      keywords: ['select all', 'all', 'cutout'],
    },
    {
      id: 'selection.clear',
      label: 'Clear Cutout (Deselect)',
      subtitle: 'Remove active marching ants selection',
      category: 'Cutout & Mask',
      shortcut: '⌘D',
      keywords: ['deselect', 'clear', 'none', 'selection'],
    },
    {
      id: 'selection.invert',
      label: 'Flip Cutout (Invert Selection)',
      subtitle: 'Swap what is selected vs unselected',
      category: 'Cutout & Mask',
      keywords: ['invert', 'flip', 'reverse', 'selection'],
    },
    {
      id: 'tool.sel-magnetic',
      label: 'Magnet Lasso (Snap-to-Edge Cutout)',
      subtitle: 'Auto-snaps to crisp object edges as you trace',
      category: 'Cutout & Mask',
      shortcut: 'S',
      keywords: ['magnetic', 'lasso', 'snap', 'edge', 'trace', 'cutout', 'selection'],
    },
    {
      id: 'tool.sel-quick',
      label: 'Quick Select Brush (Paint-to-Select)',
      subtitle: 'Brush over any object to grow a matching cutout',
      category: 'Cutout & Mask',
      shortcut: 'Q',
      keywords: ['quick', 'select', 'brush', 'paint', 'grow', 'cutout', 'selection'],
    },
    {
      id: 'selection.color-range',
      label: 'Pick Matching Colors (Color Range)',
      subtitle: 'Click canvas colors + Fuzziness slider for smooth color cutouts',
      category: 'Cutout & Mask',
      keywords: ['color range', 'eyedropper', 'fuzziness', 'pick color', 'chroma', 'cutout', 'selection'],
    },
    {
      id: 'selection.refine-edge',
      label: 'Refine Hair & Edges (Select & Mask)',
      subtitle: 'Smart guided-filter edge lock, feather, contrast & halo cleanup',
      category: 'Cutout & Mask',
      keywords: ['refine', 'edge', 'hair', 'select and mask', 'matting', 'decontaminate', 'halo', 'defringe', 'feather'],
    },
    {
      id: 'selection.modify.expand',
      label: 'Expand Cutout (+6px)',
      subtitle: 'Grow your selection outward evenly',
      category: 'Cutout & Mask',
      keywords: ['expand', 'dilate', 'bigger', 'modify', 'selection', 'cutout'],
    },
    {
      id: 'selection.modify.contract',
      label: 'Shrink / Contract Cutout (-6px)',
      subtitle: 'Pull your selection edge inward cleanly',
      category: 'Cutout & Mask',
      keywords: ['contract', 'shrink', 'erode', 'smaller', 'modify', 'selection', 'cutout'],
    },
    {
      id: 'selection.modify.border',
      label: 'Cutout Border Ring (8px)',
      subtitle: 'Turn the selection outline into a crisp band',
      category: 'Cutout & Mask',
      keywords: ['border', 'outline', 'ring', 'modify', 'selection', 'cutout'],
    },
    {
      id: 'selection.modify.smooth',
      label: 'Smooth Cutout Corners',
      subtitle: 'Round jagged selection edges gently',
      category: 'Cutout & Mask',
      keywords: ['smooth', 'round', 'corners', 'modify', 'selection', 'cutout'],
    },
    {
      id: 'selection.modify.feather',
      label: 'Soften / Feather Cutout (8px)',
      subtitle: 'Fade selection edges smoothly for natural blending',
      category: 'Cutout & Mask',
      keywords: ['feather', 'soften', 'blur', 'fade', 'modify', 'selection', 'cutout'],
    },
    {
      id: 'selection.grow',
      label: 'Grow Cutout to Nearby Colors',
      subtitle: 'Expand selection to touching areas of similar color',
      category: 'Cutout & Mask',
      keywords: ['grow', 'adjacent', 'similar', 'wand', 'selection', 'cutout'],
    },
    {
      id: 'selection.similar',
      label: 'Select All Similar Colors',
      subtitle: 'Find matching colors anywhere on the canvas',
      category: 'Cutout & Mask',
      keywords: ['similar', 'color', 'everywhere', 'selection', 'cutout'],
    },
    {
      id: 'selection.transform',
      label: 'Transform Cutout (Move / Scale / Rotate)',
      subtitle: 'Nudge, resize, or spin just the selection outline',
      category: 'Cutout & Mask',
      keywords: ['transform selection', 'move selection', 'scale selection', 'rotate cutout'],
    },
    {
      id: 'selection.save-channel',
      label: 'Save Cutout as Named Channel',
      subtitle: 'Bookmark your current selection to reload anytime',
      category: 'Cutout & Mask',
      keywords: ['save selection', 'channel', 'alpha', 'bookmark', 'cutout'],
    },
    {
      id: 'mask.from-selection',
      label: 'Turn Cutout Into Hide/Reveal Mask',
      subtitle: 'Non-destructively mask the active layer using your selection',
      category: 'Cutout & Mask',
      keywords: ['mask', 'layer mask', 'hide', 'reveal', 'cutout'],
    },
    {
      id: 'view.mode-toggle',
      label: 'Switch Simple / Pro Workspace',
      subtitle: 'Toggle between cozy Simple tools and full Pro controls',
      category: 'View',
      keywords: ['simple', 'pro', 'mode', 'workspace', 'advanced', 'beginner'],
    },
    {
      id: 'view.fullscreen',
      label: 'Toggle Fullscreen Focus Mode',
      subtitle: 'Expand Studio to fill the whole screen (Esc to exit)',
      category: 'View',
      shortcut: 'F',
      keywords: ['fullscreen', 'focus', 'zen', 'maximize', 'expand'],
    },
    {
      id: 'view.split-before-after',
      label: 'Toggle Live Split Before / After Curtain',
      subtitle: 'Drag the curtain to compare your edits vs original or Look A/B/C',
      category: 'View',
      shortcut: '\\',
      keywords: ['before', 'after', 'split', 'compare', 'curtain', 'original'],
    },
    {
      id: 'view.fit',
      label: 'Fit Canvas to Screen',
      subtitle: 'Center and zoom so the full document fits neatly',
      category: 'View',
      shortcut: '0',
      keywords: ['fit', 'zoom', 'reset', 'center', 'screen'],
    },
    {
      id: 'view.zoom-100',
      label: 'Zoom to 100% Actual Pixels',
      subtitle: '1:1 pixel preview',
      category: 'View',
      shortcut: '1',
      keywords: ['100', 'actual pixels', 'zoom'],
    },
    {
      id: 'view.zoom-pixel-grid',
      label: 'Zoom to 800% (Pixel Grid View)',
      subtitle: 'Inspect exact individual pixels with automatic pixel grid',
      category: 'View',
      keywords: ['800', 'pixel grid', 'zoom', 'pixels', 'closeup'],
    },
    {
      id: 'view.grid',
      label: 'Toggle Alignment Grid',
      subtitle: 'Show or hide helper guide grid lines',
      category: 'View',
      keywords: ['grid', 'guides', 'align'],
    },
    {
      id: 'view.rulers',
      label: 'Toggle Top & Left Rulers',
      subtitle: 'Show px / % / in / cm rulers and drag out guides (⌘R)',
      category: 'View',
      shortcut: '⌘R',
      keywords: ['rulers', 'guides', 'px', 'inches', 'cm', 'percent', 'measure'],
    },
    {
      id: 'view.snapping',
      label: 'Toggle Magnetic Smart Snapping',
      subtitle: 'Snap layers to center, edges, guides & equal spacing badges',
      category: 'View',
      keywords: ['snap', 'snapping', 'smart guides', 'magnetic', 'spacing', 'align'],
    },
    {
      id: 'guides.clear',
      label: 'Clear All Canvas Guides',
      subtitle: 'Remove all horizontal and vertical draggable guides',
      category: 'View',
      keywords: ['clear guides', 'remove guides', 'rulers'],
    },
    {
      id: 'tool.vec-pen',
      label: 'Cubic Bezier Pen Tool',
      subtitle: 'Click for corners, drag for smooth handles, Alt-drag to break tangents',
      category: 'Tools',
      shortcut: 'P',
      keywords: ['pen', 'bezier', 'curve', 'path', 'vector', 'anchor'],
    },
    {
      id: 'tool.direct-select',
      label: 'Edit Anchor Points (Direct Selection)',
      subtitle: 'Drag Bezier anchors & tangent handles live on canvas',
      category: 'Tools',
      shortcut: 'A',
      keywords: ['direct selection', 'anchor', 'handle', 'bezier', 'edit points', 'path'],
    },
    {
      id: 'vector.convert-to-path',
      label: 'Convert Shape to Editable Bezier Path',
      subtitle: 'Unlock individual anchors & handles on any parametric shape',
      category: 'Layers',
      keywords: ['convert', 'bezier', 'path', 'editable', 'vector', 'anchors'],
    },
    {
      id: 'vector.boolean-union',
      label: 'Path Boolean: Union (Combine Shapes)',
      subtitle: 'Merge the active vector shape with the vector layer below it',
      category: 'Layers',
      keywords: ['boolean', 'union', 'combine', 'merge', 'path', 'vector'],
    },
    {
      id: 'vector.boolean-subtract',
      label: 'Path Boolean: Subtract (Cut Out)',
      subtitle: 'Cut the active vector shape out of the vector layer below it',
      category: 'Layers',
      keywords: ['boolean', 'subtract', 'minus', 'cut', 'path', 'vector'],
    },
    {
      id: 'vector.boolean-intersect',
      label: 'Path Boolean: Intersect (Keep Overlap)',
      subtitle: 'Keep only the overlapping region of two vector layers',
      category: 'Layers',
      keywords: ['boolean', 'intersect', 'overlap', 'path', 'vector'],
    },
    {
      id: 'vector.boolean-exclude',
      label: 'Path Boolean: Exclude (XOR)',
      subtitle: 'Keep non-overlapping areas of two vector layers',
      category: 'Layers',
      keywords: ['boolean', 'exclude', 'xor', 'path', 'vector'],
    },
    {
      id: 'text.to-outlines',
      label: 'Convert Text to Editable Vector Outlines',
      subtitle: 'Turn text letters into editable Bezier vector paths via opentype.js',
      category: 'Layers',
      keywords: ['outlines', 'convert text', 'vectorize', 'opentype', 'typography', 'path'],
    },
    {
      id: 'align.center-h',
      label: 'Align Layer Center Horizontally',
      subtitle: 'Snap layer center to horizontal canvas center',
      category: 'Layers',
      keywords: ['align', 'center', 'horizontal', 'middle'],
    },
    {
      id: 'align.middle-v',
      label: 'Align Layer Middle Vertically',
      subtitle: 'Snap layer middle to vertical canvas center',
      category: 'Layers',
      keywords: ['align', 'middle', 'vertical', 'center'],
    },
    {
      id: 'align.distribute-h',
      label: 'Distribute Layers Evenly (Horizontal)',
      subtitle: 'Space 3+ visible layers with identical horizontal gaps',
      category: 'Layers',
      keywords: ['distribute', 'spacing', 'horizontal', 'even', 'align'],
    },
    {
      id: 'align.distribute-v',
      label: 'Distribute Layers Evenly (Vertical)',
      subtitle: 'Space 3+ visible layers with identical vertical gaps',
      category: 'Layers',
      keywords: ['distribute', 'spacing', 'vertical', 'even', 'align'],
    },
    {
      id: 'looks.save-a',
      label: 'Save Look Snapshot A',
      subtitle: 'Bookmark current layer stack to compare later',
      category: 'Looks',
      keywords: ['snapshot', 'look', 'a', 'save', 'compare'],
    },
    {
      id: 'looks.save-b',
      label: 'Save Look Snapshot B',
      subtitle: 'Bookmark a second creative variation',
      category: 'Looks',
      keywords: ['snapshot', 'look', 'b', 'save', 'compare'],
    },
    {
      id: 'looks.save-c',
      label: 'Save Look Snapshot C',
      subtitle: 'Bookmark a third creative variation',
      category: 'Looks',
      keywords: ['snapshot', 'look', 'c', 'save', 'compare'],
    },
    {
      id: 'history.undo',
      label: 'Undo Last Step',
      category: 'Document',
      shortcut: '⌘Z',
      keywords: ['undo', 'back', 'revert'],
    },
    {
      id: 'history.redo',
      label: 'Redo Step',
      category: 'Document',
      shortcut: '⇧⌘Z',
      keywords: ['redo', 'forward'],
    },
    {
      id: 'export.pro-modal',
      label: 'Export Image / Fit Under File Size…',
      subtitle: 'Live zoomable preview, scale (1×/2×/Custom px) & target KB/MB optimizer',
      category: 'Export',
      shortcut: '⇧⌘E',
      keywords: ['export', 'download', 'target size', 'kb', 'mb', 'compress', 'optimize', 'preview', 'png', 'jpg', 'webp', 'psd', 'tiff', 'pdf', 'pig'],
    },
    {
      id: 'export.png',
      label: 'Quick Export PNG (Lossless + Transparent)',
      category: 'Export',
      keywords: ['export', 'save', 'download', 'png'],
    },
    {
      id: 'export.jpeg',
      label: 'Quick Export JPG (Small Photo File)',
      category: 'Export',
      keywords: ['export', 'save', 'download', 'jpg', 'jpeg'],
    },
    {
      id: 'export.webp',
      label: 'Quick Export WebP (Modern Web)',
      category: 'Export',
      keywords: ['export', 'save', 'download', 'webp'],
    },
    {
      id: 'export.psd',
      label: 'Export Layered Photoshop PSD',
      subtitle: 'Keeps nested folders, masks, clipping, editable text & all 27 blend modes',
      category: 'Export',
      keywords: ['export', 'psd', 'photoshop', 'layers', 'groups', 'masks'],
    },
    {
      id: 'export.tiff',
      label: 'Export Print TIFF',
      category: 'Export',
      keywords: ['export', 'tiff', 'tif', 'print'],
    },
    {
      id: 'export.pdf',
      label: 'Export PDF Page',
      category: 'Export',
      keywords: ['export', 'pdf', 'print', 'document'],
    },
    {
      id: 'project.save',
      label: 'Save Project Locally (.pig)',
      subtitle: 'Compact 100% lossless local archive (5–8× smaller than JSON)',
      category: 'Document',
      shortcut: '⌘S',
      keywords: ['save', 'project', 'pig', 'local', 'backup', 'archive', 'client side', 'file'],
    },
    {
      id: 'project.save-as',
      label: 'Save Project As… (.pig)',
      subtitle: 'Save a fresh local copy with a new filename',
      category: 'Document',
      shortcut: '⇧⌘S',
      keywords: ['save as', 'project', 'pig', 'copy', 'rename', 'local'],
    },
    {
      id: 'project.save-json',
      label: 'Save Legacy Project (.pigture.json)',
      subtitle: 'Backwards-compatible plain JSON project backup',
      category: 'Document',
      keywords: ['save', 'project', 'json', 'legacy', 'backup'],
    },
    {
      id: 'project.open',
      label: 'Open Project or PSD (.pig / .pigture.json / .psd)',
      subtitle: 'Load any local PigTure project, layered Photoshop PSD, or photo',
      category: 'Document',
      shortcut: '⌘O',
      keywords: ['open', 'load', 'import', 'pig', 'psd', 'photoshop', 'json', 'project', 'local', 'file'],
    },
    // --- Phase 5: Pro Brush, Retouch & Seamless Wrap Commands ---
    {
      id: 'tool.brush',
      label: 'Paint Brush (Pressure, Smooth & Symmetry)',
      subtitle: '8 presets, pull-string smoothing, radial/mandala symmetry',
      category: 'Tools',
      shortcut: 'B',
      keywords: ['brush', 'paint', 'draw', 'airbrush', 'watercolor', 'ink', 'pixel', 'piggy', 'symmetry'],
    },
    {
      id: 'tool.eraser',
      label: 'Eraser Brush',
      subtitle: 'Erase smoothly with any brush preset & symmetry',
      category: 'Tools',
      shortcut: 'E',
      keywords: ['eraser', 'erase', 'rub out', 'clear'],
    },
    {
      id: 'tool.clone-stamp',
      label: 'Clone Stamp (Alt+Click Source)',
      subtitle: 'Copy texture from one spot onto another with live offset crosshair',
      category: 'Tools',
      shortcut: 'S',
      keywords: ['clone', 'stamp', 'copy', 'retouch', 'duplicate'],
    },
    {
      id: 'tool.spot-heal',
      label: 'Spot Healing & Healing Brush',
      subtitle: 'Click blemishes or spots to blend them away seamlessly',
      category: 'Tools',
      shortcut: 'J',
      keywords: ['heal', 'spot heal', 'blemish', 'dust', 'remove', 'retouch', 'fix'],
    },
    {
      id: 'tool.dodge-burn',
      label: 'Dodge, Burn & Sponge Brush',
      subtitle: 'Brighten, darken, or boost/fade color in Shadows, Midtones, or Highlights',
      category: 'Tools',
      keywords: ['dodge', 'burn', 'sponge', 'lighten', 'darken', 'saturate', 'retouch'],
    },
    {
      id: 'tool.smudge-blur',
      label: 'Smudge, Blur & Sharpen Brush',
      subtitle: 'Blend wet strokes, soften skin/edges, or sharpen details',
      category: 'Tools',
      keywords: ['smudge', 'blur', 'sharpen', 'soften', 'finger paint', 'retouch'],
    },
    {
      id: 'tool.paint-bucket',
      label: 'Paint Bucket (Flood Fill)',
      subtitle: 'Splash matching color areas with tolerance & sample-all-layers',
      category: 'Tools',
      keywords: ['bucket', 'fill', 'flood fill', 'splash', 'color'],
    },
    {
      id: 'tool.gradient',
      label: 'Interactive Multi-Stop Gradient Tool',
      subtitle: 'Linear, Radial, Angle, Reflected, or Diamond gradients',
      category: 'Tools',
      shortcut: 'G',
      keywords: ['gradient', 'fade', 'linear', 'radial', 'rainbow', 'angle', 'diamond'],
    },
    {
      id: 'tool.eyedropper',
      label: 'Color Picker Loupe (Eyedropper)',
      subtitle: 'Sample any color from the canvas with live magnified loupe',
      category: 'Tools',
      shortcut: 'I',
      keywords: ['eyedropper', 'pick color', 'sample', 'loupe', 'swatch', 'hex'],
    },
    {
      id: 'brush.gradient-editor',
      label: 'Edit Multi-Stop Gradient Colors...',
      subtitle: 'Add, move, and recolor stops in the Gradient Editor',
      category: 'Tools',
      keywords: ['gradient editor', 'stops', 'color ramp', 'multi-stop'],
    },
    {
      id: 'brush.custom-tip-from-selection',
      label: 'Create Custom Brush Tip from Cutout Selection',
      subtitle: 'Turn your active selection into a reusable custom brush stamp',
      category: 'Tools',
      keywords: ['custom brush', 'brush tip', 'stamp', 'selection', 'define brush preset'],
    },
    {
      id: 'brush.symmetry-mandala',
      label: 'Turn On Live Mandala Symmetry Painting',
      subtitle: 'Mirror & rotate strokes across 6 radial mandala spokes live',
      category: 'Tools',
      keywords: ['symmetry', 'mandala', 'radial', 'mirror', 'kaleidoscope', 'spokes'],
    },
    {
      id: 'retouch.content-aware-fill',
      label: 'Content-Aware Magic Fill (Erase Selected Object)',
      subtitle: 'Automatically fill your selected area with matching surroundings in Web Worker',
      category: 'Cutout & Mask',
      keywords: ['content aware', 'magic fill', 'inpaint', 'remove object', 'heal', 'telea', 'patch'],
    },
    {
      id: 'wrap.toggle',
      label: 'Toggle Live 3×3 Seamless Tile Wrap Painting',
      subtitle: 'Paint across any edge with live 3×3 Grid, Half-Drop, or Brick preview',
      category: 'View',
      keywords: ['seamless', 'wrap', 'tile', '3x3', 'pattern', 'half-drop', 'brick', 'toroidal'],
    },
    {
      id: 'wrap.auto-repair',
      label: '1-Click Auto Seam Repair (Seamless Tile)',
      subtitle: 'Flatten lighting & smooth tile borders automatically in Web Worker',
      category: 'Document',
      keywords: ['seam', 'repair', 'auto fix', 'seamless', 'tile', 'pattern'],
    },
    // --- Phase 8: Beyond-Photoshop Superpowers Commands ---
    {
      id: 'superpowers.extract-palette',
      label: '1-Click Dominant Color Palette Extractor',
      subtitle: 'Find dominant colors, copy Hex or CSS variables & live-swap any swatch',
      category: 'Looks',
      keywords: ['palette', 'dominant', 'colors', 'swatches', 'hex', 'css variables', 'extract', 'brand'],
    },
    {
      id: 'superpowers.cvd-deuteranopia',
      label: 'Preview Colorblindness: Deuteranopia (Green-Blind)',
      subtitle: 'Live viewport-only vision check — exported photos stay full color',
      category: 'View',
      keywords: ['colorblind', 'cvd', 'accessibility', 'deuteranopia', 'protanopia', 'tritanopia', 'achromatopsia', 'proof'],
    },
    {
      id: 'superpowers.cvd-reset',
      label: 'Reset Colorblindness Preview to Normal Vision',
      subtitle: 'Turn off viewport colorblindness simulation',
      category: 'View',
      keywords: ['normal vision', 'reset colorblind', 'cvd off', 'proofing'],
    },
    {
      id: 'superpowers.macros',
      label: 'Open Macro Recipe Recorder & Batch Photo Replay',
      subtitle: 'Record edits, replay starter looks, import/export .pigrecipe.json & batch ZIP',
      category: 'Looks',
      keywords: ['macro', 'recipe', 'record', 'replay', 'batch', 'automate', 'pigrecipe', 'starter'],
    },
    {
      id: 'superpowers.safe-zones-reels',
      label: 'Toggle 9:16 Reels / TikTok Safe-Zone Overlay',
      subtitle: 'See top, bottom & right-rail social UI danger zones live on canvas',
      category: 'View',
      keywords: ['safe zone', 'reels', 'tiktok', 'shorts', '9:16', 'instagram', 'youtube', 'print bleed', 'overlay'],
    },
    {
      id: 'superpowers.multi-crop',
      label: '1-Click Multi-Crop Export Pack (Social & Print ZIP)',
      subtitle: 'Frame focal points for 9:16, 4:5, 1:1, 16:9 & Print Bleed and export one ZIP',
      category: 'Export',
      keywords: ['multi crop', 'export pack', 'zip', 'social', 'reels', 'youtube', 'instagram', 'print bleed', 'focal'],
    },
  ];
  builtinCommands.forEach((c) => commandRegistry.register(c));
}

registerPhase1Defaults();
