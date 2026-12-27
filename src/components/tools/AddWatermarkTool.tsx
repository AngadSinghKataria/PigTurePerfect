import React, { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { Download, Archive, Type, Image as ImageIcon, Plus } from 'lucide-react';
import { ImageDropzone } from '@/components/ui/ImageDropzone';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, loadImageFromBlob } from '@/lib/download';

type PlacementMode = 'single' | 'diagonal-tile' | 'grid-tile';
type Anchor = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';

interface BatchImage {
  id: string;
  name: string;
  canvas: HTMLCanvasElement;
}

export const AddWatermarkTool: React.FC = () => {
  const [batch, setBatch] = useState<BatchImage[]>([]);
  const [wmType, setWmType] = useState<'text' | 'logo'>('text');
  const [text, setText] = useState('© PigTure Perfect');
  const [fontFamily, setFontFamily] = useState('Fredoka, sans-serif');
  const [fontSize, setFontSize] = useState(46);
  const [color, setColor] = useState('#FFFFFF');
  const [outlineColor, setOutlineColor] = useState('#3B1F16');
  const [outlineWidth, setOutlineWidth] = useState(4);
  const [dropShadow, setDropShadow] = useState(true);

  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null);
  const [logoScale, setLogoScale] = useState(25);

  const [placement, setPlacement] = useState<PlacementMode>('single');
  const [anchor, setAnchor] = useState<Anchor>('br');
  const [posNorm, setPosNorm] = useState<{ x: number; y: number } | null>(null);
  const [opacity, setOpacity] = useState(72);
  const [rotation, setRotation] = useState(-18);
  const [tileSpacing, setTileSpacing] = useState(220);
  const [blendMode, setBlendMode] = useState<GlobalCompositeOperation>('source-over');

  const previewRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  const addCanvas = useCallback((c: HTMLCanvasElement, name: string) => {
    setBatch((prev) => [...prev, { id: `${Date.now()}-${Math.random()}`, name, canvas: c }]);
  }, []);

  usePendingImage((c, name) => addCanvas(c, name));

  const handleMulti = async (files: File[]) => {
    for (const f of files) {
      const img = await loadImageFromBlob(f);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d')!.drawImage(img, 0, 0);
      addCanvas(c, f.name);
    }
  };

  const renderWatermarked = useCallback(
    (base: HTMLCanvasElement): HTMLCanvasElement => {
      const out = document.createElement('canvas');
      out.width = base.width;
      out.height = base.height;
      const ctx = out.getContext('2d')!;
      ctx.drawImage(base, 0, 0);

      const drawStampAt = (cx: number, cy: number) => {
        ctx.save();
        ctx.globalAlpha = opacity / 100;
        ctx.globalCompositeOperation = blendMode;
        ctx.translate(cx, cy);
        ctx.rotate((rotation * Math.PI) / 180);

        if (wmType === 'logo' && logoImg) {
          const targetW = (out.width * logoScale) / 100;
          const targetH = (logoImg.height / logoImg.width) * targetW;
          if (dropShadow) {
            ctx.shadowColor = 'rgba(59, 31, 22, 0.55)';
            ctx.shadowBlur = 10;
            ctx.shadowOffsetX = 4;
            ctx.shadowOffsetY = 4;
          }
          ctx.drawImage(logoImg, -targetW / 2, -targetH / 2, targetW, targetH);
        } else {
          ctx.font = `800 ${fontSize}px ${fontFamily}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if (dropShadow) {
            ctx.shadowColor = 'rgba(59, 31, 22, 0.65)';
            ctx.shadowBlur = 6;
            ctx.shadowOffsetX = 4;
            ctx.shadowOffsetY = 4;
          }
          if (outlineWidth > 0) {
            ctx.lineWidth = outlineWidth;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = outlineColor;
            ctx.strokeText(text || 'PigTure', 0, 0);
          }
          ctx.fillStyle = color;
          ctx.fillText(text || 'PigTure', 0, 0);
        }
        ctx.restore();
      };

      if (placement === 'single') {
        const marginX = out.width * 0.14;
        const marginY = out.height * 0.12;
        const anchorCoords: Record<Anchor, [number, number]> = {
          tl: [marginX, marginY],
          tc: [out.width / 2, marginY],
          tr: [out.width - marginX, marginY],
          ml: [marginX, out.height / 2],
          mc: [out.width / 2, out.height / 2],
          mr: [out.width - marginX, out.height / 2],
          bl: [marginX, out.height - marginY],
          bc: [out.width / 2, out.height - marginY],
          br: [out.width - marginX, out.height - marginY],
        };
        const [cx, cy] = posNorm ? [posNorm.x * out.width, posNorm.y * out.height] : anchorCoords[anchor];
        drawStampAt(cx, cy);
      } else {
        const step = Math.max(90, tileSpacing);
        for (let row = -1, y = -step; y < out.height + step; row++, y += step) {
          const offsetX = placement === 'diagonal-tile' && row % 2 !== 0 ? step / 2 : 0;
          for (let x = -step; x < out.width + step; x += step) {
            drawStampAt(x + offsetX, y);
          }
        }
      }

      return out;
    },
    [
      wmType,
      text,
      fontFamily,
      fontSize,
      color,
      outlineColor,
      outlineWidth,
      dropShadow,
      logoImg,
      logoScale,
      placement,
      anchor,
      posNorm,
      opacity,
      rotation,
      tileSpacing,
      blendMode,
    ]
  );

  useEffect(() => {
    const first = batch[0];
    const view = previewRef.current;
    if (!first || !view) return;
    const comp = renderWatermarked(first.canvas);
    view.width = comp.width;
    view.height = comp.height;
    view.getContext('2d')!.drawImage(comp, 0, 0);
  }, [batch, renderWatermarked]);

  const exportSingle = async () => {
    if (!batch[0]) return;
    const out = renderWatermarked(batch[0].canvas);
    const blob = await canvasToBlob(out, 'image/png');
    downloadBlob(blob, `${batch[0].name.replace(/\.[^.]+$/, '')}-watermarked.png`);
  };

  const exportBatchZip = async () => {
    const zip = new JSZip();
    for (let i = 0; i < batch.length; i++) {
      const out = renderWatermarked(batch[i].canvas);
      const blob = await canvasToBlob(out, 'image/png');
      zip.file(`${batch[i].name.replace(/\.[^.]+$/, '')}-wm-${i + 1}.png`, blob);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, 'pigture-watermarked-batch.zip');
  };

  if (batch.length === 0) {
    return (
      <ImageDropzone
        multiple
        onImageLoaded={(c, name, f) => {
          if (!f) addCanvas(c, name);
        }}
        onMultipleFiles={handleMulti}
        samplePreset="sunset-raw"
        sampleLabel="Try Sunset Photo Sample"
      />
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="comic-card space-y-4 bg-white p-5 lg:col-span-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold">Watermark Maker</h2>
          <label className="comic-btn comic-btn-sky cursor-pointer px-2.5 py-1 text-xs">
            <Plus className="h-3.5 w-3.5" /> Add Pics ({batch.length})
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) handleMulti(Array.from(e.target.files));
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {/* Text vs Logo */}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setWmType('text')} className={`comic-btn py-2 text-xs ${wmType === 'text' ? 'comic-btn-pink' : 'comic-btn-white'}`}>
            <Type className="h-4 w-4" /> Text Stamp
          </button>
          <button type="button" onClick={() => setWmType('logo')} className={`comic-btn py-2 text-xs ${wmType === 'logo' ? 'comic-btn-pink' : 'comic-btn-white'}`}>
            <ImageIcon className="h-4 w-4" /> Logo Image
          </button>
        </div>

        {wmType === 'text' ? (
          <div className="space-y-3">
            <input type="text" value={text} onChange={(e) => setText(e.target.value)} className="comic-input w-full text-sm" placeholder="Watermark text..." />
            <div className="grid grid-cols-2 gap-2">
              <select value={fontFamily} onChange={(e) => setFontFamily(e.target.value)} className="comic-input text-xs">
                <option value="Fredoka, sans-serif">Fredoka (Cartoon)</option>
                <option value="Nunito, sans-serif">Nunito (Clean)</option>
                <option value="Georgia, serif">Georgia (Serif)</option>
                <option value="monospace">Monospace (Stamp)</option>
              </select>
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-bold">Fill</label>
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 rounded border-2 border-[#3B1F16]" />
                <label className="text-[11px] font-bold">Stroke</label>
                <input type="color" value={outlineColor} onChange={(e) => setOutlineColor(e.target.value)} className="h-8 w-10 rounded border-2 border-[#3B1F16]" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-extrabold">Text Size: {fontSize}px</label>
                <input type="range" min={16} max={140} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="pig-slider" />
              </div>
              <div>
                <label className="text-xs font-extrabold">Outline: {outlineWidth}px</label>
                <input type="range" min={0} max={14} value={outlineWidth} onChange={(e) => setOutlineWidth(Number(e.target.value))} className="pig-slider" />
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
            <label className="comic-btn comic-btn-yellow w-full cursor-pointer py-2 text-xs">
              Pick Your Logo (PNG / SVG)
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setLogoImg(await loadImageFromBlob(f));
                }}
              />
            </label>
            <div>
              <label className="text-xs font-extrabold">Logo Size: {logoScale}%</label>
              <input type="range" min={5} max={80} value={logoScale} onChange={(e) => setLogoScale(Number(e.target.value))} className="pig-slider" />
            </div>
          </div>
        )}

        {/* Placement Mode */}
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              ['single', 'Single / Drag'],
              ['diagonal-tile', 'Repeat Diagonal'],
              ['grid-tile', 'Repeat Grid'],
            ] as const
          ).map(([m, lbl]) => (
            <button key={m} type="button" onClick={() => setPlacement(m)} className={`rounded-xl border-2 border-[#3B1F16] py-1.5 text-xs font-extrabold ${placement === m ? 'bg-[#FFD23F]' : 'bg-white'}`}>
              {lbl}
            </button>
          ))}
        </div>

        {placement === 'single' ? (
          <div>
            <p className="mb-1 text-xs font-extrabold">Quick Snap Spot (or drag right on the pic):</p>
            <div className="grid w-36 grid-cols-3 gap-1">
              {(['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'] as Anchor[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => {
                    setAnchor(a);
                    setPosNorm(null);
                  }}
                  className={`h-7 rounded-lg border-2 border-[#3B1F16] text-[10px] font-extrabold uppercase ${
                    anchor === a && !posNorm ? 'bg-[#FF85B3]' : 'bg-[#FFF9F2]'
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div>
            <label className="text-xs font-extrabold">Space Between Repeats: {tileSpacing}px</label>
            <input type="range" min={100} max={460} value={tileSpacing} onChange={(e) => setTileSpacing(Number(e.target.value))} className="pig-slider" />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-extrabold">See-Through (Opacity): {opacity}%</label>
            <input type="range" min={5} max={100} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} className="pig-slider" />
          </div>
          <div>
            <label className="text-xs font-extrabold">Tilt Angle: {rotation}°</label>
            <input type="range" min={-180} max={180} value={rotation} onChange={(e) => setRotation(Number(e.target.value))} className="pig-slider" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <select value={blendMode} onChange={(e) => setBlendMode(e.target.value as GlobalCompositeOperation)} className="comic-input text-xs">
            <option value="source-over">Style: Normal</option>
            <option value="overlay">Style: Overlay</option>
            <option value="multiply">Style: Multiply</option>
            <option value="screen">Style: Screen</option>
            <option value="soft-light">Style: Soft Light</option>
          </select>
          <label className="flex items-center gap-1.5 text-xs font-bold">
            <input type="checkbox" checked={dropShadow} onChange={(e) => setDropShadow(e.target.checked)} className="h-4 w-4 accent-[#FF5470]" />
            Drop Shadow
          </label>
        </div>

        <div className="flex flex-col gap-2 pt-2">
          <button type="button" onClick={exportSingle} className="comic-btn comic-btn-primary w-full py-2.5 text-sm">
            <Download className="h-4 w-4" /> Save Watermarked PNG
          </button>
          {batch.length > 1 && (
            <button type="button" onClick={exportBatchZip} className="comic-btn comic-btn-green w-full py-2 text-sm">
              <Archive className="h-4 w-4" /> Save All ({batch.length} pics) as ZIP
            </button>
          )}
        </div>
      </div>

      {/* Interactive Preview */}
      <div className="comic-card bg-white p-4 lg:col-span-7">
        <div className="mb-2 flex items-center justify-between text-xs font-extrabold">
          <span>{placement === 'single' ? 'Drag right on the picture to move your watermark' : 'Live Repeating Pattern Preview'}</span>
          <button type="button" onClick={() => setBatch([])} className="comic-btn comic-btn-white px-2.5 py-1 text-xs">
            Start Over
          </button>
        </div>
        <div className="checkerboard-bg flex items-center justify-center rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
          <canvas
            ref={previewRef}
            onPointerDown={(e) => {
              if (placement !== 'single') return;
              draggingRef.current = true;
              const rect = e.currentTarget.getBoundingClientRect();
              setPosNorm({
                x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
                y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
              });
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current || placement !== 'single') return;
              const rect = e.currentTarget.getBoundingClientRect();
              setPosNorm({
                x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
                y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
              });
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
            className="max-h-[500px] max-w-full cursor-move touch-none rounded-lg"
          />
        </div>
      </div>
    </div>
  );
};
