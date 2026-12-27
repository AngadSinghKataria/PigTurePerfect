import React, { useEffect, useState } from 'react';
import { FilePlus2, Image as ImageIcon, Maximize2, X } from 'lucide-react';
import { loadImageFromBlob } from '@/lib/download';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import { DOCUMENT_PRESETS, type CanvasAnchor, type DocumentPreset } from '@/lib/studio/types';

interface NewDocumentModalProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const NewDocumentModal: React.FC<NewDocumentModalProps> = ({ engine, snap }) => {
  const [name, setName] = useState('My PigTure Canvas');
  const [width, setWidth] = useState(1920);
  const [height, setHeight] = useState(1080);
  const [dpi, setDpi] = useState(72);
  const [background, setBackground] = useState<'transparent' | 'white' | 'custom'>('white');
  const [backgroundColor, setBackgroundColor] = useState('#FFF0F6');
  const [includeSample, setIncludeSample] = useState(true);
  const [category, setCategory] = useState<'all' | 'social' | 'video' | 'print'>('all');

  if (!snap.newDocModalOpen) return null;

  const filteredPresets =
    category === 'all'
      ? DOCUMENT_PRESETS
      : DOCUMENT_PRESETS.filter((p) => p.category === category);

  const pickPreset = (preset: DocumentPreset) => {
    setName(preset.name);
    setWidth(preset.width);
    setHeight(preset.height);
    setDpi(preset.dpi);
    setBackground(preset.background);
    setBackgroundColor(preset.backgroundColor);
  };

  const handleMatchPhoto = async (file: File) => {
    const img = await loadImageFromBlob(file);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    c.getContext('2d')!.drawImage(img, 0, 0);
    engine.createNewDocument({
      name: file.name.replace(/\.[^.]+$/, ''),
      width: c.width,
      height: c.height,
      dpi: 72,
      background: 'transparent',
      backgroundColor: '#FFFFFF',
      matchPhotoCanvas: c,
      matchPhotoName: file.name,
    });
  };

  return (
    <div
      data-studio-new-doc-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B1F16]/45 p-3 backdrop-blur-[2px]"
      onClick={() => engine.setNewDocModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New Canvas Size & Presets"
        className="comic-card max-h-[90vh] w-full max-w-2xl overflow-y-auto bg-white p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-[#3B1F16]">
            <FilePlus2 className="h-5 w-5 text-[#FF5470]" /> Start a New Canvas
          </h2>
          <button
            type="button"
            onClick={() => engine.setNewDocModalOpen(false)}
            className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-1 hover:bg-[#FFD23F]"
            aria-label="Close new canvas dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category filter + Match Photo shortcut */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['all', 'All Presets'],
                ['social', 'Social'],
                ['video', '1080p / 4K'],
                ['print', 'Print (300 DPI)'],
              ] as const
            ).map(([cat, lbl]) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-xl border-2 border-[#3B1F16] px-2.5 py-1 text-xs font-extrabold ${
                  category === cat ? 'bg-[#FFD23F]' : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <label className="comic-btn comic-btn-sky cursor-pointer px-3 py-1.5 text-xs">
            <ImageIcon className="h-3.5 w-3.5" /> Match Photo Size
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleMatchPhoto(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {/* Preset Cards */}
        <div className="mb-4 grid gap-2 sm:grid-cols-3">
          {filteredPresets.map((p) => {
            const active = width === p.width && height === p.height && dpi === p.dpi;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => pickPreset(p)}
                data-preset-id={p.id}
                className={`rounded-2xl border-2 border-[#3B1F16] p-2.5 text-left transition-colors ${
                  active ? 'bg-[#FFD23F] shadow-[2px_2px_0_#3B1F16]' : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate font-display text-xs font-extrabold text-[#3B1F16]">
                    {p.name}
                  </span>
                  {p.badge && (
                    <span className="shrink-0 rounded-full border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[9px] font-extrabold">
                      {p.badge}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[10px] font-semibold text-[#5C3629]">{p.subtitle}</p>
              </button>
            );
          })}
        </div>

        {/* Custom Dimensions Form */}
        <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3 text-xs">
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-0.5 block font-extrabold">Canvas Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="comic-input w-full py-1 text-xs"
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <div>
                <label className="mb-0.5 block font-extrabold">Width (px)</label>
                <input
                  type="number"
                  min={16}
                  max={8192}
                  value={width}
                  onChange={(e) => setWidth(Number(e.target.value))}
                  className="comic-input w-full py-1 text-xs"
                />
              </div>
              <div>
                <label className="mb-0.5 block font-extrabold">Height (px)</label>
                <input
                  type="number"
                  min={16}
                  max={8192}
                  value={height}
                  onChange={(e) => setHeight(Number(e.target.value))}
                  className="comic-input w-full py-1 text-xs"
                />
              </div>
              <div>
                <label className="mb-0.5 block font-extrabold">DPI</label>
                <input
                  type="number"
                  min={72}
                  max={600}
                  value={dpi}
                  onChange={(e) => setDpi(Number(e.target.value))}
                  className="comic-input w-full py-1 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-extrabold">Backdrop:</span>
              {(['white', 'transparent', 'custom'] as const).map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => setBackground(bg)}
                  className={`rounded-lg border border-[#3B1F16] px-2 py-0.5 text-[11px] font-bold capitalize ${
                    background === bg ? 'bg-[#FFD23F]' : 'bg-white'
                  }`}
                >
                  {bg}
                </button>
              ))}
              {background === 'custom' && (
                <input
                  type="color"
                  value={backgroundColor}
                  onChange={(e) => setBackgroundColor(e.target.value)}
                />
              )}
            </div>

            <label className="flex items-center gap-1.5 font-bold">
              <input
                type="checkbox"
                checked={includeSample}
                onChange={(e) => setIncludeSample(e.target.checked)}
                className="accent-[#FF5470]"
              />
              Start with Sample Photo
            </label>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => engine.setNewDocModalOpen(false)}
            className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              engine.createNewDocument({
                name: name.trim() || 'Untitled Canvas',
                width,
                height,
                dpi,
                background,
                backgroundColor,
                includeSample,
              })
            }
            data-create-doc-confirm
            className="comic-btn comic-btn-primary px-4 py-1.5 text-xs"
          >
            Create Canvas ({width}×{height}px)
          </button>
        </div>
      </div>
    </div>
  );
};

export const ResizeCanvasModal: React.FC<NewDocumentModalProps> = ({ engine, snap }) => {
  const [width, setWidth] = useState(snap.doc.width);
  const [height, setHeight] = useState(snap.doc.height);
  const [anchor, setAnchor] = useState<CanvasAnchor>('center');
  const [scaleLayers, setScaleLayers] = useState(false);

  useEffect(() => {
    if (snap.resizeCanvasModalOpen) {
      setWidth(snap.doc.width);
      setHeight(snap.doc.height);
    }
  }, [snap.resizeCanvasModalOpen, snap.doc.width, snap.doc.height]);

  if (!snap.resizeCanvasModalOpen) return null;

  const anchors: CanvasAnchor[] = [
    'top-left',
    'top-center',
    'top-right',
    'middle-left',
    'center',
    'middle-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
  ];

  return (
    <div
      data-studio-resize-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B1F16]/45 p-3 backdrop-blur-[2px]"
      onClick={() => engine.setResizeCanvasModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Resize Canvas"
        className="comic-card w-full max-w-md bg-white p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold">
            <Maximize2 className="h-4 w-4 text-[#FF5470]" /> Resize Canvas
          </h2>
          <button
            type="button"
            onClick={() => engine.setResizeCanvasModalOpen(false)}
            className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-1"
            aria-label="Close resize dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-0.5 block font-extrabold">Width (px)</label>
              <input
                type="number"
                min={16}
                max={8192}
                value={width}
                onChange={(e) => setWidth(Number(e.target.value))}
                className="comic-input w-full py-1 text-xs"
              />
            </div>
            <div>
              <label className="mb-0.5 block font-extrabold">Height (px)</label>
              <input
                type="number"
                min={16}
                max={8192}
                value={height}
                onChange={(e) => setHeight(Number(e.target.value))}
                className="comic-input w-full py-1 text-xs"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 font-bold">
            <input
              type="checkbox"
              checked={scaleLayers}
              onChange={(e) => setScaleLayers(e.target.checked)}
              className="accent-[#FF5470]"
            />
            Stretch/scale all layers to fit new size
          </label>

          {!scaleLayers && (
            <div>
              <p className="mb-1.5 font-extrabold">Pin Existing Art To:</p>
              <div className="grid w-36 grid-cols-3 gap-1">
                {anchors.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setAnchor(a)}
                    title={a}
                    className={`h-8 rounded-lg border-2 border-[#3B1F16] text-[10px] font-extrabold ${
                      anchor === a ? 'bg-[#FFD23F]' : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
                    }`}
                  >
                    {a === 'center' ? '●' : '·'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => engine.setResizeCanvasModalOpen(false)}
            className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => engine.resizeCanvas(width, height, anchor, scaleLayers)}
            className="comic-btn comic-btn-primary px-4 py-1.5 text-xs"
          >
            Apply Resize
          </button>
        </div>
      </div>
    </div>
  );
};
