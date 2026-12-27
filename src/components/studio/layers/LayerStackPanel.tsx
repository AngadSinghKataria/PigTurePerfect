import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownRight,
  Eye,
  EyeOff,
  FlipHorizontal,
  FlipVertical,
  Folder,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  Grid2x2,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  Move,
  Paintbrush,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Type,
  Unlink2,
  Unlock,
  X,
} from 'lucide-react';
import {
  renderLayerThumbnailDataUrl,
  renderMaskThumbnailDataUrl,
} from '@/lib/studio/compositor/canvas2dCompositor';
import { getActiveLayerStyleBadges } from '@/lib/studio/compositor/layerStyleShaders';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  BLEND_MODE_META,
  isBlendIfActive,
  isLayerLocked,
  LAYER_COLOR_TAGS,
  type BlendMode27,
  type LayerColorTag,
  type LayerKind,
  type StudioLayerNode,
  type VectorMaskPreset,
} from '@/lib/studio/types';
import { LayerStylesPanel } from './LayerStylesPanel';

interface LayerStackPanelProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

type KindFilter = 'all' | LayerKind;

const KIND_FILTERS: ReadonlyArray<{ id: KindFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Photos' },
  { id: 'raster', label: 'Paint' },
  { id: 'group', label: 'Folders' },
  { id: 'text', label: 'Text' },
  { id: 'vector', label: 'Shapes' },
  { id: 'adjustment', label: 'Glow' },
  { id: 'fill', label: 'Fills' },
];

const BLEND_GROUPS: ReadonlyArray<
  'Normal' | 'Darken' | 'Lighten' | 'Contrast' | 'Compare' | 'Color'
> = ['Normal', 'Darken', 'Lighten', 'Contrast', 'Compare', 'Color'];

function getTagSwatch(tag?: LayerColorTag): string {
  const found = LAYER_COLOR_TAGS.find((t) => t.id === tag);
  return found?.swatch ?? 'transparent';
}

function getKindIcon(kind: LayerKind, collapsed?: boolean): React.ReactNode {
  switch (kind) {
    case 'group':
      return collapsed ? <Folder className="h-3.5 w-3.5 text-[#7C3AED]" /> : <FolderOpen className="h-3.5 w-3.5 text-[#7C3AED]" />;
    case 'image':
      return <ImageIcon className="h-3.5 w-3.5 text-[#0284C7]" />;
    case 'raster':
      return <Paintbrush className="h-3.5 w-3.5 text-[#16A34A]" />;
    case 'text':
      return <Type className="h-3.5 w-3.5 text-[#CA8A04]" />;
    case 'vector':
      return <Square className="h-3.5 w-3.5 text-[#DB2777]" />;
    case 'adjustment':
      return <Sparkles className="h-3.5 w-3.5 text-[#EA580C]" />;
    case 'fill':
      return <Grid2x2 className="h-3.5 w-3.5 text-[#9333EA]" />;
  }
}

export const LayerStackPanel: React.FC<LayerStackPanelProps> = ({ engine, snap }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [expandedFxRows, setExpandedFxRows] = useState<Record<string, boolean>>({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [dragLayerId, setDragLayerId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{
    targetId: string;
    zone: 'above' | 'inside' | 'below';
  } | null>(null);

  const activeLayer = engine.getActiveLayer();
  const totalLayers = Object.keys(snap.doc.layersById).length;
  const queryLower = searchQuery.trim().toLowerCase();

  // Memoize live tiny thumbnails keyed on snapshot version so they stay crisp & fast
  const thumbnails = useMemo(() => {
    const map = new Map<string, { layerUrl: string | null; maskUrl: string | null }>();
    for (const layer of Object.values(snap.doc.layersById)) {
      map.set(layer.id, {
        layerUrl: renderLayerThumbnailDataUrl(layer, snap.doc, engine.tileStore, engine.assetStore),
        maskUrl: layer.mask ? renderMaskThumbnailDataUrl(layer, snap.doc, engine.tileStore) : null,
      });
    }
    return map;
  }, [snap.version, snap.doc, engine.tileStore, engine.assetStore]);

  const matchesFilter = (layer: StudioLayerNode): boolean => {
    const nameMatch = !queryLower || layer.name.toLowerCase().includes(queryLower);
    const kindMatch = kindFilter === 'all' || layer.kind === kindFilter;
    if (nameMatch && kindMatch) return true;
    // Keep parent groups visible when any descendant matches active search/filter
    if (layer.kind === 'group') {
      const kids = snap.doc.childOrderByGroup[layer.id] ?? [];
      return kids.some((cid) => {
        const child = snap.doc.layersById[cid];
        return child ? matchesFilter(child) : false;
      });
    }
    return false;
  };

  const handleDropOnRow = (target: StudioLayerNode, zone: 'above' | 'inside' | 'below') => {
    if (!dragLayerId || dragLayerId === target.id) {
      setDragLayerId(null);
      setDropHint(null);
      return;
    }

    if (zone === 'inside' && target.kind === 'group') {
      const kids = snap.doc.childOrderByGroup[target.id] ?? [];
      engine.moveLayerTo(dragLayerId, target.id, kids.length);
    } else {
      const targetParentId = target.parentId;
      const list = targetParentId
        ? snap.doc.childOrderByGroup[targetParentId] ?? []
        : snap.doc.rootOrder;
      const filteredList = list.filter((id) => id !== dragLayerId);
      const tIdx = filteredList.indexOf(target.id);
      if (tIdx >= 0) {
        // Remember: list is bottom-to-top, so "above" visually is index tIdx + 1!
        const insertIdx = zone === 'above' ? tIdx + 1 : tIdx;
        engine.moveLayerTo(dragLayerId, targetParentId, insertIdx);
      }
    }
    setDragLayerId(null);
    setDropHint(null);
  };

  const renderLayerTree = (idsBottomToTop: string[], depth: number): React.ReactNode => {
    const topDown = [...idsBottomToTop].reverse();
    return topDown.map((id) => {
      const layer = snap.doc.layersById[id];
      if (!layer || !matchesFilter(layer)) return null;

      const isSelected = layer.id === activeLayer?.id;
      const isGroup = layer.kind === 'group';
      const children = isGroup ? snap.doc.childOrderByGroup[layer.id] ?? [] : [];
      const fxBadges = getActiveLayerStyleBadges(layer.styles);
      const fxExpanded = Boolean(expandedFxRows[layer.id]);
      const thumb = thumbnails.get(layer.id);
      const tagSwatch = getTagSwatch(layer.colorTag);
      const hasBlendIf = isBlendIfActive(layer.blendIf);
      const isDropTarget = dropHint?.targetId === layer.id;

      const siblingIndexBottomUp = idsBottomToTop.indexOf(layer.id);
      const canClip = siblingIndexBottomUp > 0;

      return (
        <React.Fragment key={layer.id}>
          <div
            data-layer-row={layer.id}
            data-layer-kind={layer.kind}
            data-layer-clipped={layer.clippingMask ? 'true' : 'false'}
            draggable={renamingId !== layer.id}
            onDragStart={(e) => {
              setDragLayerId(layer.id);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', layer.id);
            }}
            onDragOver={(e) => {
              if (!dragLayerId || dragLayerId === layer.id) return;
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
              const zone: 'above' | 'inside' | 'below' =
                isGroup && relY > 0.25 && relY < 0.75
                  ? 'inside'
                  : relY < 0.5
                    ? 'above'
                    : 'below';
              setDropHint({ targetId: layer.id, zone });
            }}
            onDragLeave={() => {
              if (dropHint?.targetId === layer.id) setDropHint(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dropHint?.targetId === layer.id) {
                handleDropOnRow(layer, dropHint.zone);
              }
            }}
            onDragEnd={() => {
              setDragLayerId(null);
              setDropHint(null);
            }}
            onClick={(e) => {
              if (e.altKey) {
                e.preventDefault();
                engine.toggleClippingMask(layer.id);
                return;
              }
              engine.setActiveLayer(layer.id);
            }}
            style={{
              marginLeft: `${Math.min(depth * 14, 42)}px`,
              borderLeftWidth: tagSwatch !== 'transparent' ? '6px' : undefined,
              borderLeftColor: tagSwatch !== 'transparent' ? tagSwatch : undefined,
            }}
            className={`relative flex min-w-0 cursor-pointer flex-col gap-1 rounded-xl border-2 border-[#3B1F16] px-1.5 py-1.5 text-xs transition-colors ${
              isSelected
                ? 'bg-[#FFB8D9] shadow-[2px_2px_0_#3B1F16]'
                : isDropTarget && dropHint?.zone === 'inside'
                  ? 'bg-[#E9D5FF]'
                  : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
            } ${
              isDropTarget && dropHint?.zone === 'above'
                ? 'border-t-4 border-t-[#FF5470]'
                : isDropTarget && dropHint?.zone === 'below'
                  ? 'border-b-4 border-b-[#FF5470]'
                  : ''
            }`}
            title="Click to select • Alt+Click to toggle Clipping Mask • Drag to reorder or nest in a folder"
          >
            <div className="flex min-w-0 items-center justify-between gap-1">
              <div className="flex min-w-0 flex-1 items-center gap-1">
                {/* Visibility Eye */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    engine.toggleLayerVisibility(layer.id);
                  }}
                  aria-label={`Toggle visibility for ${layer.name}`}
                  className="shrink-0 rounded p-0.5 hover:bg-white/70"
                >
                  {layer.visible ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 opacity-40" />
                  )}
                </button>

                {/* Clipping Mask Downward Arrow */}
                {layer.clippingMask && (
                  <span
                    className="shrink-0 text-[#FF5470]"
                    title="Clipped to the layer below (Alt+Click to release)"
                  >
                    <CornerDownRight className="h-3.5 w-3.5" />
                  </span>
                )}

                {/* Group Expand/Collapse Chevron */}
                {isGroup && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      engine.toggleGroupCollapsed(layer.id);
                    }}
                    aria-label={layer.collapsed ? 'Expand folder' : 'Collapse folder'}
                    className="shrink-0 rounded p-0.5 hover:bg-white/70"
                  >
                    {layer.collapsed ? (
                      <ChevronRight className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}

                {/* Live Tiny Layer Thumbnail */}
                <div className="checkerboard-bg flex h-6 w-8 shrink-0 items-center justify-center overflow-hidden rounded border border-[#3B1F16]/60 bg-white">
                  {thumb?.layerUrl ? (
                    <img
                      src={thumb.layerUrl}
                      alt=""
                      className="h-full w-full object-contain"
                      draggable={false}
                    />
                  ) : (
                    getKindIcon(layer.kind, layer.collapsed)
                  )}
                </div>

                {/* Mask Link Chain + Live Mask Thumbnail (Shift+Click toggles disable/enable!) */}
                {layer.mask && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        engine.toggleLayerMaskLinked(layer.id);
                      }}
                      title={
                        layer.mask.linked
                          ? 'Mask Linked to layer movement (click to unlink)'
                          : 'Mask Unlinked — layer slides behind stationary mask (click to link)'
                      }
                      aria-label="Toggle mask link"
                      className="rounded p-0.5 hover:bg-white/80"
                    >
                      {layer.mask.linked ? (
                        <Link2 className="h-3 w-3 text-[#3B1F16]" />
                      ) : (
                        <Unlink2 className="h-3 w-3 text-[#FF5470]" />
                      )}
                    </button>
                    <button
                      type="button"
                      data-mask-thumb={layer.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (e.shiftKey) {
                          engine.toggleLayerMaskEnabled(layer.id);
                        } else {
                          engine.setActiveLayer(layer.id);
                        }
                      }}
                      title="Layer Mask • Shift+Click to temporarily disable/enable mask"
                      className="relative h-6 w-7 overflow-hidden rounded border border-[#3B1F16] bg-white"
                    >
                      {thumb?.maskUrl ? (
                        <img
                          src={thumb.maskUrl}
                          alt="Mask preview"
                          className="h-full w-full object-cover"
                          draggable={false}
                        />
                      ) : (
                        <span className="text-[8px] font-extrabold">M</span>
                      )}
                      {!layer.mask.enabled && (
                        <span className="absolute inset-0 flex items-center justify-center bg-white/75 text-[#FF5470]">
                          <X className="h-4 w-4 stroke-[3]" />
                        </span>
                      )}
                    </button>
                  </div>
                )}

                {/* Layer Name (double-click to rename) + Badges */}
                <div className="min-w-0 flex-1">
                  {renamingId === layer.id ? (
                    <input
                      type="text"
                      value={renameDraft}
                      autoFocus
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => {
                        engine.renameLayer(layer.id, renameDraft);
                        setRenamingId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          engine.renameLayer(layer.id, renameDraft);
                          setRenamingId(null);
                        } else if (e.key === 'Escape') {
                          setRenamingId(null);
                        }
                      }}
                      className="w-full rounded border border-[#3B1F16] bg-white px-1 py-0.5 text-[11px] font-bold"
                    />
                  ) : (
                    <div
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setRenamingId(layer.id);
                        setRenameDraft(layer.name);
                      }}
                      className="flex min-w-0 items-center gap-1"
                    >
                      <span className="truncate font-extrabold text-[#3B1F16]">{layer.name}</span>
                      {isGroup && (
                        <span className="shrink-0 rounded bg-[#F3E8FF] px-1 text-[9px] font-extrabold text-[#6D28D9]">
                          {layer.blendMode === 'pass-through' ? 'Pass' : layer.blendMode}
                        </span>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1 text-[9px] font-bold text-[#6B4436]">
                    <span>
                      {layer.blendMode !== 'normal' && layer.blendMode !== 'pass-through'
                        ? `${layer.blendMode} · `
                        : ''}
                      {layer.opacity}%
                      {layer.fillOpacity < 100 ? ` · Fill ${layer.fillOpacity}%` : ''}
                    </span>
                    {hasBlendIf && (
                      <span className="rounded bg-[#E0F2FE] px-1 text-[8px] font-extrabold text-[#0369A1]">
                        Blend If
                      </span>
                    )}
                    {fxBadges.length > 0 && (
                      <button
                        type="button"
                        data-fx-pill-toggle={layer.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedFxRows((prev) => ({ ...prev, [layer.id]: !prev[layer.id] }));
                        }}
                        className="rounded border border-[#3B1F16]/40 bg-[#FFD23F] px-1 text-[8px] font-extrabold text-[#3B1F16]"
                        title="Show/hide active Layer Effects (fx)"
                      >
                        fx {fxBadges.length} {fxExpanded ? '▴' : '▾'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Row Quick Actions */}
              <div className="flex shrink-0 items-center gap-0.5">
                {canClip && (
                  <button
                    type="button"
                    data-clip-toggle={layer.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      engine.toggleClippingMask(layer.id);
                    }}
                    aria-label="Toggle clipping mask"
                    title="Clip to layer below (Alt+Click)"
                    className={`rounded p-0.5 ${
                      layer.clippingMask ? 'bg-[#FF5470] text-white' : 'hover:bg-white/70'
                    }`}
                  >
                    <CornerDownRight className="h-3 w-3" />
                  </button>
                )}
                {layer.parentId && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      engine.unnestLayer(layer.id);
                    }}
                    aria-label="Move out of folder"
                    title="Move out of folder"
                    className="rounded p-0.5 hover:bg-white/70"
                  >
                    <FolderOutput className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    engine.reorderRootLayer(layer.id, 'up');
                  }}
                  aria-label="Move layer up"
                  className="rounded p-0.5 hover:bg-white/70"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    engine.reorderRootLayer(layer.id, 'down');
                  }}
                  aria-label="Move layer down"
                  className="rounded p-0.5 hover:bg-white/70"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    engine.duplicateLayer(layer.id);
                  }}
                  aria-label="Duplicate layer"
                  className="rounded p-0.5 hover:bg-white/70"
                >
                  <Copy className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    engine.deleteLayer(layer.id);
                  }}
                  aria-label="Delete layer"
                  className="rounded p-0.5 hover:bg-white/70"
                >
                  <Trash2 className="h-3 w-3 text-[#FF5470]" />
                </button>
              </div>
            </div>

            {/* Collapsible fx Pills */}
            {fxExpanded && fxBadges.length > 0 && (
              <div className="flex flex-wrap gap-1 border-t border-[#3B1F16]/15 pt-1 pl-5">
                {fxBadges.map((b) => (
                  <span
                    key={b.key}
                    className="rounded-md border border-[#3B1F16]/40 bg-white px-1.5 py-0.5 text-[9px] font-extrabold text-[#3B1F16]"
                  >
                    fx: {b.label}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Nested Group Children */}
          {isGroup && !layer.collapsed && (
            children.length > 0 ? (
              renderLayerTree(children, depth + 1)
            ) : (
              <div
                style={{ marginLeft: `${Math.min((depth + 1) * 14, 42)}px` }}
                className="rounded-lg border border-dashed border-[#3B1F16]/35 bg-[#FFF9F2] px-2 py-1 text-[10px] font-bold text-[#6B4436]"
              >
                Empty folder — drag any layer here or click + Shape / + Text!
              </div>
            )
          )}
        </React.Fragment>
      );
    });
  };

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <p className="flex items-center gap-1.5 font-display text-sm font-extrabold">
          <Layers className="h-4 w-4 text-[#FF5470]" /> Layers ({totalLayers})
        </p>
        <div className="flex flex-wrap items-center gap-1">
          {activeLayer && activeLayer.kind !== 'group' && (
            <button
              type="button"
              onClick={() => engine.groupLayer(activeLayer.id)}
              data-group-active-btn
              className="rounded-lg border-2 border-[#3B1F16] bg-[#F3E8FF] px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
              title="Wrap the selected layer inside a new Layer Folder"
            >
              <FolderPlus className="inline h-3 w-3" /> Group
            </button>
          )}
          {activeLayer && activeLayer.kind === 'group' && (
            <button
              type="button"
              onClick={() => engine.ungroupLayer(activeLayer.id)}
              className="rounded-lg border-2 border-[#3B1F16] bg-[#FFF9F2] px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
              title="Release children out of this folder"
            >
              Ungroup
            </button>
          )}
          <button
            type="button"
            onClick={() => engine.flattenLayers()}
            className="rounded-lg border-2 border-[#3B1F16] bg-[#FFF9F2] px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
            title="Merge all visible layers into one single image"
          >
            Merge All
          </button>
        </div>
      </div>

      {/* Add Layer Kind Buttons */}
      <div className="grid grid-cols-3 gap-1">
        {(
          [
            ['adjustment', '+ Glow', 'bg-[#FFF0F6]'],
            ['vector', '+ Shape', 'bg-[#FFF0F6]'],
            ['text', '+ Text', 'bg-[#FFF0F6]'],
            ['fill', '+ Fill', 'bg-[#FFF8D6]'],
            ['raster', '+ Paint', 'bg-[#DCFCE7]'],
            ['group', '+ Folder', 'bg-[#F3E8FF]'],
          ] as const
        ).map(([k, lbl, bg]) => (
          <button
            key={k}
            type="button"
            data-add-layer-kind={k}
            onClick={() => engine.addLayerKind(k)}
            className={`rounded-xl border-2 border-[#3B1F16] ${bg} py-1 text-[11px] font-extrabold hover:bg-[#FFD23F]`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* Search & Kind Filter */}
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-[#6B4436]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Find layer..."
            data-layer-search
            className="comic-input w-full min-w-0 py-1 pr-2 pl-6 text-[11px]"
          />
        </div>
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as KindFilter)}
          aria-label="Filter layers by kind"
          data-layer-kind-filter
          className="comic-input shrink-0 py-1 text-[11px]"
        >
          {KIND_FILTERS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </div>

      {/* Nested Layer Stack Tree */}
      <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5" data-layer-tree>
        {renderLayerTree(snap.doc.rootOrder, 0)}
      </div>

      {/* Active Layer Controls */}
      {activeLayer && (
        <div className="max-h-[340px] space-y-2.5 overflow-y-auto border-t-2 border-[#3B1F16]/15 pt-2.5 pr-0.5 text-xs">
          {/* Blend Mode (All 27 + Pass Through for Groups) & Blend If Button */}
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-0.5 block text-[10px] font-extrabold">
                Blend Style (All 27)
              </label>
              <select
                value={activeLayer.blendMode}
                data-blend-mode-select
                onChange={(e) =>
                  engine.updateActiveLayer(
                    { blendMode: e.target.value as BlendMode27 },
                    true,
                    `Changed Blend Style to ${e.target.value}`
                  )
                }
                className="comic-input w-full min-w-0 py-1 text-xs"
              >
                {activeLayer.kind === 'group' && (
                  <optgroup label="Folder Mode">
                    <option value="pass-through">Pass Through (Folder)</option>
                  </optgroup>
                )}
                {BLEND_GROUPS.map((grp) => (
                  <optgroup key={grp} label={grp}>
                    {BLEND_MODE_META.filter((b) => b.group === grp).map((b) => (
                      <option key={b.value} value={b.value}>
                        {b.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="flex min-w-0 flex-col justify-end">
              <button
                type="button"
                data-open-blendif
                onClick={() => engine.openBlendIfModal(activeLayer.id)}
                className={`flex items-center justify-center gap-1 rounded-xl border-2 border-[#3B1F16] px-2 py-1.5 text-[11px] font-extrabold ${
                  isBlendIfActive(activeLayer.blendIf)
                    ? 'bg-[#38BDF8] text-[#3B1F16]'
                    : 'bg-[#FFF9F2] hover:bg-[#FFD23F]'
                }`}
                title="Fade out dark or bright pixels smoothly (Blend If)"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {isBlendIfActive(activeLayer.blendIf) ? 'Blend If ON' : 'Blend If...'}
              </button>
            </div>
          </div>

          {/* Opacity & Fill Opacity (True Separation!) */}
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="text-[10px] font-extrabold">
                See-Through (Opacity): {activeLayer.opacity}%
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={activeLayer.opacity}
                data-opacity-slider
                onChange={(e) =>
                  engine.updateActiveLayer({ opacity: Number(e.target.value) }, false)
                }
                className="pig-slider"
              />
            </div>
            <div className="min-w-0">
              <label
                className="text-[10px] font-extrabold"
                title="Fades the layer body only — Layer Effects (fx) like Outline & Drop Shadow stay at full Opacity!"
              >
                Body Only (Fill): {activeLayer.fillOpacity}%
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={activeLayer.fillOpacity}
                data-fill-opacity-slider
                onChange={(e) =>
                  engine.updateActiveLayer({ fillOpacity: Number(e.target.value) }, false)
                }
                className="pig-slider"
              />
            </div>
          </div>

          {/* Granular Lock Bar + 7 Friendly Pastel Color Tags */}
          <div className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-[10px] font-extrabold text-[#3B1F16]">Locks:</span>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ['transparent', 'Alpha', Grid2x2, 'Lock Transparent Pixels'],
                    ['pixels', 'Pixels', Paintbrush, 'Lock Image Pixels'],
                    ['position', 'Move', Move, 'Lock Position'],
                    ['all', 'All', isLayerLocked(activeLayer) ? Lock : Unlock, 'Lock Everything'],
                  ] as const
                ).map(([flag, lbl, Icon, tip]) => (
                  <button
                    key={flag}
                    type="button"
                    data-lock-flag={flag}
                    onClick={() => engine.toggleLayerLockFlag(activeLayer.id, flag)}
                    title={tip}
                    className={`inline-flex items-center gap-0.5 rounded-md border border-[#3B1F16] px-1.5 py-0.5 text-[10px] font-extrabold ${
                      activeLayer.locks[flag]
                        ? 'bg-[#FF5470] text-white'
                        : 'bg-white text-[#3B1F16] hover:bg-[#FFD23F]'
                    }`}
                  >
                    <Icon className="h-3 w-3" /> {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-[10px] font-extrabold text-[#3B1F16]">Color Tag:</span>
              <div className="flex flex-wrap items-center gap-1">
                {LAYER_COLOR_TAGS.map((tag) => {
                  const selected = (activeLayer.colorTag ?? 'none') === tag.id;
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      data-color-tag={tag.id}
                      onClick={() => engine.setLayerColorTag(activeLayer.id, tag.id)}
                      title={tag.label}
                      aria-label={tag.label}
                      style={{
                        backgroundColor: tag.id === 'none' ? '#FFFFFF' : tag.swatch,
                      }}
                      className={`h-4 w-4 rounded-full border-2 border-[#3B1F16] transition-transform ${
                        selected ? 'scale-110 ring-2 ring-[#FF5470]' : 'opacity-80 hover:opacity-100'
                      }`}
                    >
                      {tag.id === 'none' && <X className="h-3 w-3 text-[#6B4436]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live Non-Destructive Layer Effects (fx) Panel */}
          <LayerStylesPanel engine={engine} snap={snap} layer={activeLayer} />

          {/* Enhanced Hide / Shape Cutout Mask Controls */}
          <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-display font-extrabold">Hide / Reveal Mask</span>
              <div className="flex flex-wrap items-center gap-1">
                {!activeLayer.mask ? (
                  <>
                    <button
                      type="button"
                      data-add-mask-reveal
                      onClick={() => engine.addLayerMask(activeLayer.id, 'reveal')}
                      className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                    >
                      + Reveal Mask
                    </button>
                    <button
                      type="button"
                      onClick={() => engine.addLayerMask(activeLayer.id, 'hide')}
                      className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
                    >
                      + Hide All
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => engine.toggleLayerMaskEnabled(activeLayer.id)}
                      className={`rounded-lg border border-[#3B1F16] px-1.5 py-0.5 text-[10px] font-extrabold ${
                        activeLayer.mask.enabled ? 'bg-[#57CC99]' : 'bg-white text-[#FF5470]'
                      }`}
                      title="Shift+Click mask thumb to disable/enable mask anytime"
                    >
                      {activeLayer.mask.enabled ? 'Mask ON' : 'Mask OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => engine.toggleLayerMaskLinked(activeLayer.id)}
                      className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold"
                      title="Link or unlink mask from layer movement"
                    >
                      {activeLayer.mask.linked ? 'Linked' : 'Unlinked'}
                    </button>
                    <button
                      type="button"
                      onClick={() => engine.removeLayerMask(activeLayer.id)}
                      className="rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-[#FF5470]"
                      title="Remove mask"
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>

            {activeLayer.mask && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold">
                    Mask Strength (Density): {activeLayer.mask.density}%
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={activeLayer.mask.density}
                    data-mask-density-slider
                    onChange={(e) =>
                      engine.setLayerMaskDensity(activeLayer.id, Number(e.target.value), false)
                    }
                    className="pig-slider"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold">
                    Live Soft Edge (Feather): {activeLayer.mask.featherPx}px
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={64}
                    value={activeLayer.mask.featherPx}
                    data-mask-feather-slider
                    onChange={(e) =>
                      engine.setLayerMaskFeather(activeLayer.id, Number(e.target.value), false)
                    }
                    className="pig-slider"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-1">
              <div className="flex flex-wrap gap-1">
                {(['none', 'circle', 'rounded', 'star', 'pig'] as VectorMaskPreset[]).map((vm) => (
                  <button
                    key={vm}
                    type="button"
                    onClick={() => engine.setVectorMaskPreset(vm)}
                    className={`rounded-lg border border-[#3B1F16] px-1.5 py-0.5 text-[10px] font-extrabold capitalize ${
                      (activeLayer.mask?.vectorPreset ?? 'none') === vm ? 'bg-[#FFD23F]' : 'bg-white'
                    }`}
                  >
                    {vm}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1 text-[10px] font-bold">
                <input
                  type="checkbox"
                  checked={snap.showMaskOverlay}
                  onChange={(e) => engine.setShowMaskOverlay(e.target.checked)}
                  className="accent-[#FF5470]"
                />
                Pink Mask
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => engine.setMaskBrushVal(0)}
                className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold ${
                  snap.activeTool === 'mask-paint' && snap.maskBrushVal === 0
                    ? 'bg-[#3B1F16] text-white'
                    : 'bg-white'
                }`}
              >
                Hide (Erase)
              </button>
              <button
                type="button"
                onClick={() => engine.setMaskBrushVal(128)}
                className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold ${
                  snap.activeTool === 'mask-paint' && snap.maskBrushVal === 128
                    ? 'bg-gray-600 text-white'
                    : 'bg-white'
                }`}
              >
                Half-Fade
              </button>
              <button
                type="button"
                onClick={() => engine.setMaskBrushVal(255)}
                className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold ${
                  snap.activeTool === 'mask-paint' && snap.maskBrushVal === 255
                    ? 'bg-[#57CC99]'
                    : 'bg-white'
                }`}
              >
                Bring Back
              </button>
              <button
                type="button"
                onClick={() => engine.invertLayerMask(activeLayer.id)}
                className="rounded-lg border border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-bold"
              >
                Flip Mask
              </button>
            </div>

            {/* Soft Feathered Mask Brush Sliders */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold">Brush Size: {snap.maskBrushSize}px</label>
                <input
                  type="range"
                  min={6}
                  max={180}
                  value={snap.maskBrushSize}
                  onChange={(e) => engine.setMaskBrushSize(Number(e.target.value))}
                  className="pig-slider"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold">
                  Brush Softness: {Math.round((1 - snap.maskBrushHardness) * 100)}%
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round((1 - snap.maskBrushHardness) * 100)}
                  onChange={(e) => engine.setMaskBrushHardness(1 - Number(e.target.value) / 100)}
                  className="pig-slider"
                />
              </div>
            </div>
          </div>

          {/* Transform Controls */}
          {activeLayer.kind !== 'adjustment' &&
            activeLayer.kind !== 'fill' &&
            activeLayer.kind !== 'group' && (
              <div className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-display font-extrabold">Size, Spin &amp; 3D Tilt</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        engine.updateActiveLayer(
                          { transform: { ...activeLayer.transform, flipH: !activeLayer.transform.flipH } },
                          true,
                          'Flipped Horizontally'
                        )
                      }
                      className="rounded border border-[#3B1F16] bg-white p-1"
                      title="Flip Left/Right"
                    >
                      <FlipHorizontal className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        engine.updateActiveLayer(
                          { transform: { ...activeLayer.transform, flipV: !activeLayer.transform.flipV } },
                          true,
                          'Flipped Vertically'
                        )
                      }
                      className="rounded border border-[#3B1F16] bg-white p-1"
                      title="Flip Up/Down"
                    >
                      <FlipVertical className="h-3 w-3" />
                    </button>
                    {activeLayer.kind === 'image' && (
                      <button
                        type="button"
                        onClick={() => {
                          const nextMode =
                            activeLayer.transform.warpMode === 'perspective' ? 'none' : 'perspective';
                          engine.updateActiveLayer(
                            { transform: { ...activeLayer.transform, warpMode: nextMode } },
                            true,
                            nextMode === 'perspective' ? 'Enabled 3D Tilt' : 'Reset 3D Tilt'
                          );
                          if (nextMode === 'perspective') engine.selectTool('perspective');
                        }}
                        className={`rounded border border-[#3B1F16] px-1.5 text-[10px] font-extrabold ${
                          activeLayer.transform.warpMode === 'perspective' ? 'bg-[#FFD23F]' : 'bg-white'
                        }`}
                      >
                        3D Tilt
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold">
                      Size: {Math.round(activeLayer.transform.scaleX * 100)}%
                    </label>
                    <input
                      type="range"
                      min={0.1}
                      max={3}
                      step={0.05}
                      value={activeLayer.transform.scaleX}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        engine.updateActiveLayer(
                          { transform: { ...activeLayer.transform, scaleX: v, scaleY: v } },
                          false
                        );
                      }}
                      className="pig-slider"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold">
                      Spin: {Math.round(activeLayer.transform.rotation)}°
                    </label>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={activeLayer.transform.rotation}
                      onChange={(e) =>
                        engine.updateActiveLayer(
                          { transform: { ...activeLayer.transform, rotation: Number(e.target.value) } },
                          false
                        )
                      }
                      className="pig-slider"
                    />
                  </div>
                </div>
              </div>
            )}

          {/* Kind-specific: Adjustment */}
          {activeLayer.kind === 'adjustment' && activeLayer.adjustment?.type === 'basic-glow' && (
            <div className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
              <p className="font-display font-extrabold">Color Glow-Up Sliders</p>
              {(
                [
                  ['brightness', 'Brightness', 40, 180, '%'],
                  ['contrast', 'Contrast', 40, 200, '%'],
                  ['saturation', 'Color Pop (Sat)', 0, 220, '%'],
                  ['hue', 'Color Shift (Hue)', -180, 180, '°'],
                  ['blur', 'Soft Blur', 0, 12, 'px'],
                ] as const
              ).map(([key, lbl, min, max, unit]) => {
                const adj = activeLayer.adjustment as Extract<
                  NonNullable<typeof activeLayer.adjustment>,
                  { type: 'basic-glow' }
                >;
                return (
                  <div key={key}>
                    <label className="text-[10px] font-bold">
                      {lbl}: {adj[key]}
                      {unit}
                    </label>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      value={adj[key]}
                      onChange={(e) =>
                        engine.updateActiveLayer(
                          { adjustment: { ...adj, [key]: Number(e.target.value) } },
                          false
                        )
                      }
                      className="pig-slider"
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* Kind-specific: Text */}
          {activeLayer.kind === 'text' && activeLayer.text && (
            <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
              <input
                type="text"
                value={activeLayer.text.text}
                onChange={(e) =>
                  engine.updateActiveLayer(
                    { text: { ...activeLayer.text!, text: e.target.value } },
                    false
                  )
                }
                className="comic-input w-full min-w-0 py-1 text-xs"
              />
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  Fill
                  <input
                    type="color"
                    value={activeLayer.text.fillColor}
                    onChange={(e) =>
                      engine.updateActiveLayer(
                        { text: { ...activeLayer.text!, fillColor: e.target.value } },
                        false
                      )
                    }
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  Outline
                  <input
                    type="color"
                    value={activeLayer.text.strokeColor}
                    onChange={(e) =>
                      engine.updateActiveLayer(
                        { text: { ...activeLayer.text!, strokeColor: e.target.value } },
                        false
                      )
                    }
                  />
                </label>
              </div>
              <div>
                <label className="text-[10px] font-bold">Size: {activeLayer.text.fontSize}px</label>
                <input
                  type="range"
                  min={18}
                  max={220}
                  value={activeLayer.text.fontSize}
                  onChange={(e) =>
                    engine.updateActiveLayer(
                      { text: { ...activeLayer.text!, fontSize: Number(e.target.value) } },
                      false
                    )
                  }
                  className="pig-slider"
                />
              </div>
            </div>
          )}

          {/* Kind-specific: Vector Shape */}
          {activeLayer.kind === 'vector' && activeLayer.vector && (
            <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
              <div className="flex flex-wrap gap-1">
                {(['rect', 'circle', 'star', 'speech', 'pig'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() =>
                      engine.updateActiveLayer(
                        { vector: { ...activeLayer.vector!, shapeType: st } },
                        true,
                        `Changed Shape to ${st}`
                      )
                    }
                    className={`rounded border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold capitalize ${
                      activeLayer.vector?.shapeType === st ? 'bg-[#FFD23F]' : 'bg-white'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  Fill
                  <input
                    type="color"
                    value={activeLayer.vector.fillColor}
                    onChange={(e) =>
                      engine.updateActiveLayer(
                        { vector: { ...activeLayer.vector!, fillColor: e.target.value } },
                        false
                      )
                    }
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  Outline
                  <input
                    type="color"
                    value={activeLayer.vector.strokeColor}
                    onChange={(e) =>
                      engine.updateActiveLayer(
                        { vector: { ...activeLayer.vector!, strokeColor: e.target.value } },
                        false
                      )
                    }
                  />
                </label>
              </div>
            </div>
          )}

          {/* Kind-specific: Fill / Pattern */}
          {activeLayer.kind === 'fill' && activeLayer.fill && (
            <div className="space-y-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-2.5">
              <div className="flex flex-wrap gap-1">
                {(['solid', 'polka', 'stripes', 'gradient', 'radial-gradient'] as const).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() =>
                      engine.updateActiveLayer(
                        { fill: { ...activeLayer.fill!, fillType: pt } },
                        true,
                        `Changed Fill to ${pt}`
                      )
                    }
                    className={`rounded border border-[#3B1F16] px-2 py-0.5 text-[10px] font-bold capitalize ${
                      activeLayer.fill?.fillType === pt ? 'bg-[#FFD23F]' : 'bg-white'
                    }`}
                  >
                    {pt}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  Color 1
                  <input
                    type="color"
                    value={activeLayer.fill.color1}
                    onChange={(e) =>
                      engine.updateActiveLayer(
                        { fill: { ...activeLayer.fill!, color1: e.target.value } },
                        false
                      )
                    }
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px] font-bold">
                  Color 2
                  <input
                    type="color"
                    value={activeLayer.fill.color2}
                    onChange={(e) =>
                      engine.updateActiveLayer(
                        { fill: { ...activeLayer.fill!, color2: e.target.value } },
                        false
                      )
                    }
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
