import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Type, FileSearch, Upload } from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { canvasToBlob, downloadBlob, loadImageFromBlob } from '@/lib/download';
import {
  glyphToSvg,
  inspectFontBuffer,
  textToVectorData,
  textToVectorSvg,
  type FontInspectionResult,
  type GlyphSummary,
} from '@/lib/engines/fontInspector';

export const TextFontsTool: React.FC = () => {
  const [tab, setTab] = useState<'overlay' | 'inspector'>('overlay');

  // Text Overlay state
  const [bgCanvas, setBgCanvas] = useState<HTMLCanvasElement | null>(null);
  const [text, setText] = useState('OINK! PIGTURE PERFECT');
  const [fontFamily, setFontFamily] = useState('Fredoka');
  const [customFontName, setCustomFontName] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(64);
  const [curveRadius, setCurveRadius] = useState(0); // -100..100 arch amount
  const [letterSpacing, setLetterSpacing] = useState(2);
  const [lineHeight, setLineHeight] = useState(1.2);
  const [fill1, setFill1] = useState('#FFD23F');
  const [fill2, setFill2] = useState('#FF85B3');
  const [useGradient, setUseGradient] = useState(true);
  const [stroke1Color, setStroke1Color] = useState('#3B1F16');
  const [stroke1W, setStroke1W] = useState(8);
  const [stroke2Color, setStroke2Color] = useState('#FFFFFF');
  const [stroke2W, setStroke2W] = useState(4);
  const [shadowOffset, setShadowOffset] = useState(8);
  const [speechBubble, setSpeechBubble] = useState(true);
  const [transparentBg, setTransparentBg] = useState(false);

  const previewRef = useRef<HTMLCanvasElement>(null);

  // Font Inspector state
  const [inspection, setInspection] = useState<FontInspectionResult | null>(null);
  const [inspectorText, setInspectorText] = useState('PigTure!');
  const [selectedGlyph, setSelectedGlyph] = useState<GlyphSummary | null>(null);
  const [fontError, setFontError] = useState<string | null>(null);

  usePendingImage((c) => setBgCanvas(c));

  const handleCustomFontUpload = async (file: File) => {
    setFontError(null);
    try {
      const ab = await file.arrayBuffer();
      // Register font face for overlay canvas
      const faceName = `CustomFont_${Date.now()}`;
      const fontFace = new FontFace(faceName, ab.slice(0));
      await fontFace.load();
      document.fonts.add(fontFace);
      setCustomFontName(file.name);
      setFontFamily(faceName);

      // Also parse via opentype.js for the Font Inspector!
      try {
        const res = inspectFontBuffer(ab);
        setInspection(res);
        setSelectedGlyph(res.glyphs.find((g) => g.char && g.char.trim()) ?? res.glyphs[0] ?? null);
      } catch {
        // woff2 may not be directly parsed by opentype.js without decompression; keep canvas font working cleanly
        setFontError('Loaded font for Canvas Overlay! For full opentype.js glyph extraction, upload a .ttf, .otf, or .woff font.');
      }
    } catch (e) {
      setFontError(e instanceof Error ? e.message : 'Failed to load font file');
    }
  };

  const renderOverlay = useCallback(() => {
    const c = previewRef.current;
    if (!c) return;
    const w = bgCanvas ? bgCanvas.width : 900;
    const h = bgCanvas ? bgCanvas.height : 500;
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    if (bgCanvas) {
      ctx.drawImage(bgCanvas, 0, 0);
    } else if (!transparentBg) {
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#FFF0F6');
      bg.addColorStop(1, '#FFF9F2');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
    }

    const cx = w / 2;
    const cy = h / 2;

    if (speechBubble) {
      ctx.save();
      const bw = Math.min(w * 0.84, Math.max(320, text.length * fontSize * 0.62));
      const bh = Math.min(h * 0.7, fontSize * 2.4);
      const bx = cx - bw / 2;
      const by = cy - bh / 2 - 12;
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#3B1F16';
      ctx.lineWidth = 6;
      ctx.shadowColor = '#3B1F16';
      ctx.shadowOffsetX = 6;
      ctx.shadowOffsetY = 6;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 34);
      ctx.fill();
      ctx.stroke();
      // Speech tail
      ctx.shadowColor = 'transparent';
      ctx.beginPath();
      ctx.moveTo(cx - 40, by + bh - 3);
      ctx.lineTo(cx - 68, by + bh + 38);
      ctx.lineTo(cx - 4, by + bh - 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.font = `800 ${fontSize}px "${fontFamily}", Fredoka, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    const makeFillStyle = (yTop: number, yBot: number) => {
      if (!useGradient) return fill1;
      const g = ctx.createLinearGradient(0, yTop, 0, yBot);
      g.addColorStop(0, fill1);
      g.addColorStop(1, fill2);
      return g;
    };

    const drawStyledChar = (str: string, x: number, y: number) => {
      // Hard comic drop shadow
      if (shadowOffset > 0) {
        ctx.fillStyle = '#3B1F16';
        ctx.fillText(str, x + shadowOffset, y + shadowOffset);
      }
      // Outer outline (stroke 2)
      if (stroke2W > 0) {
        ctx.strokeStyle = stroke2Color;
        ctx.lineWidth = stroke1W + stroke2W * 2;
        ctx.strokeText(str, x, y);
      }
      // Primary comic outline (stroke 1)
      if (stroke1W > 0) {
        ctx.strokeStyle = stroke1Color;
        ctx.lineWidth = stroke1W;
        ctx.strokeText(str, x, y);
      }
      ctx.fillStyle = makeFillStyle(y - fontSize / 2, y + fontSize / 2);
      ctx.fillText(str, x, y);
    };

    const lines = (text || 'Oink!').split('\n');
    if (Math.abs(curveRadius) < 4) {
      lines.forEach((line, li) => {
        const y = cy + (li - (lines.length - 1) / 2) * fontSize * lineHeight;
        if (letterSpacing === 0) {
          drawStyledChar(line, cx, y);
        } else {
          const chars = Array.from(line);
          const widths = chars.map((ch) => ctx.measureText(ch).width + letterSpacing);
          const totalW = widths.reduce((a, b) => a + b, 0) - letterSpacing;
          let curX = cx - totalW / 2;
          chars.forEach((ch, ci) => {
            const cw = widths[ci] - letterSpacing;
            drawStyledChar(ch, curX + cw / 2, y);
            curX += widths[ci];
          });
        }
      });
    } else {
      // Curved / Arched comic text along circular arc!
      const flat = lines.join(' ');
      const chars = Array.from(flat);
      const R = 1400 / Math.max(8, Math.abs(curveRadius)) * 12;
      const sign = curveRadius > 0 ? 1 : -1;
      const widths = chars.map((ch) => ctx.measureText(ch).width + letterSpacing);
      const totalArc = widths.reduce((a, b) => a + b, 0);
      let angle = -(totalArc / R) / 2;

      chars.forEach((ch, ci) => {
        const cw = widths[ci];
        const charAngle = angle + (cw / 2) / R;
        ctx.save();
        ctx.translate(cx, cy + sign * R);
        ctx.rotate(sign * charAngle);
        drawStyledChar(ch, 0, -sign * R);
        ctx.restore();
        angle += cw / R;
      });
    }
    ctx.restore();
  }, [
    bgCanvas,
    text,
    fontFamily,
    fontSize,
    curveRadius,
    letterSpacing,
    lineHeight,
    fill1,
    fill2,
    useGradient,
    stroke1Color,
    stroke1W,
    stroke2Color,
    stroke2W,
    shadowOffset,
    speechBubble,
    transparentBg,
  ]);

  useEffect(() => {
    if (tab === 'overlay') renderOverlay();
  }, [tab, renderOverlay]);

  const exportOverlayPng = async () => {
    if (!previewRef.current) return;
    const blob = await canvasToBlob(previewRef.current, 'image/png');
    downloadBlob(blob, 'pigture-typography.png');
  };

  const exportGlyphPng = (g: GlyphSummary) => {
    const svg = glyphToSvg(g);
    const img = new Image();
    img.onload = async () => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      c.getContext('2d')!.drawImage(img, 0, 0, 512, 512);
      const blob = await canvasToBlob(c, 'image/png');
      downloadBlob(blob, `glyph-${g.name || g.index}.png`);
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => setTab('overlay')} className={`comic-btn text-sm ${tab === 'overlay' ? 'comic-btn-primary' : 'comic-btn-white'}`}>
          <Type className="h-4 w-4" /> Comic Text Overlay Editor
        </button>
        <button type="button" onClick={() => setTab('inspector')} className={`comic-btn text-sm ${tab === 'inspector' ? 'comic-btn-yellow' : 'comic-btn-white'}`}>
          <FileSearch className="h-4 w-4" /> Font Extraction &amp; Inspector (opentype.js)
        </button>
      </div>

      {tab === 'overlay' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="comic-card space-y-4 bg-white p-5 lg:col-span-5">
            <textarea
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="comic-input w-full text-sm"
              placeholder="Type your comic headline..."
            />

            <div className="grid grid-cols-2 gap-2">
              <select value={fontFamily} onChange={(e) => setFontFamily(e.target.value)} className="comic-input text-xs">
                <option value="Fredoka">Fredoka (Cartoon)</option>
                <option value="Baloo 2">Baloo 2 (Chunky)</option>
                <option value="Nunito">Nunito (Rounded)</option>
                <option value="Impact">Impact (Meme)</option>
                <option value="Georgia">Georgia (Display Serif)</option>
                {customFontName && <option value={fontFamily}>Uploaded: {customFontName}</option>}
              </select>
              <label className="comic-btn comic-btn-sky cursor-pointer py-1.5 text-xs">
                <Upload className="h-3.5 w-3.5" /> Load Font File
                <input
                  type="file"
                  accept=".ttf,.otf,.woff,.woff2"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleCustomFontUpload(f);
                  }}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-xs font-extrabold">Font Size: {fontSize}px</label><input type="range" min={20} max={140} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">Arch / Curve: {curveRadius}</label><input type="range" min={-100} max={100} value={curveRadius} onChange={(e) => setCurveRadius(Number(e.target.value))} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">Tracking: {letterSpacing}px</label><input type="range" min={-4} max={24} value={letterSpacing} onChange={(e) => setLetterSpacing(Number(e.target.value))} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">Line Height: {lineHeight}</label><input type="range" min={0.9} max={2} step={0.05} value={lineHeight} onChange={(e) => setLineHeight(Number(e.target.value))} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">Inner Outline: {stroke1W}px</label><input type="range" min={0} max={20} value={stroke1W} onChange={(e) => setStroke1W(Number(e.target.value))} className="pig-slider" /></div>
              <div><label className="text-xs font-extrabold">Outer Outline: {stroke2W}px</label><input type="range" min={0} max={16} value={stroke2W} onChange={(e) => setStroke2W(Number(e.target.value))} className="pig-slider" /></div>
            </div>

            <div><label className="text-xs font-extrabold">Hard Comic Shadow: {shadowOffset}px</label><input type="range" min={0} max={22} value={shadowOffset} onChange={(e) => setShadowOffset(Number(e.target.value))} className="pig-slider" /></div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
              <label className="flex items-center gap-1">Fill 1 <input type="color" value={fill1} onChange={(e) => setFill1(e.target.value)} className="h-7 w-9 rounded border-2 border-[#3B1F16]" /></label>
              <label className="flex items-center gap-1">Fill 2 <input type="color" value={fill2} onChange={(e) => setFill2(e.target.value)} className="h-7 w-9 rounded border-2 border-[#3B1F16]" /></label>
              <label className="flex items-center gap-1">Stroke 1 <input type="color" value={stroke1Color} onChange={(e) => setStroke1Color(e.target.value)} className="h-7 w-9 rounded border-2 border-[#3B1F16]" /></label>
              <label className="flex items-center gap-1">Stroke 2 <input type="color" value={stroke2Color} onChange={(e) => setStroke2Color(e.target.value)} className="h-7 w-9 rounded border-2 border-[#3B1F16]" /></label>
            </div>

            <div className="flex flex-wrap gap-3 text-xs font-bold">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={useGradient} onChange={(e) => setUseGradient(e.target.checked)} className="h-4 w-4 accent-[#FF5470]" /> Gradient Fill</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={speechBubble} onChange={(e) => setSpeechBubble(e.target.checked)} className="h-4 w-4 accent-[#FF5470]" /> Speech Bubble</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={transparentBg} onChange={(e) => setTransparentBg(e.target.checked)} className="h-4 w-4 accent-[#FF5470]" /> Transparent BG</label>
            </div>

            <div className="flex flex-wrap gap-2">
              <label className="comic-btn comic-btn-white flex-1 cursor-pointer py-2 text-xs">
                <Upload className="h-3.5 w-3.5" /> Add Background Photo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const img = await loadImageFromBlob(f);
                      const c = document.createElement('canvas');
                      c.width = img.naturalWidth;
                      c.height = img.naturalHeight;
                      c.getContext('2d')!.drawImage(img, 0, 0);
                      setBgCanvas(c);
                    }
                  }}
                />
              </label>
              {bgCanvas && (
                <button type="button" onClick={() => setBgCanvas(null)} className="comic-btn comic-btn-white px-3 text-xs">
                  Clear Photo
                </button>
              )}
            </div>

            <button type="button" onClick={exportOverlayPng} className="comic-btn comic-btn-primary w-full py-2.5 text-sm">
              <Download className="h-4 w-4" /> Export Typography PNG
            </button>
          </div>

          <div className="comic-card flex items-center justify-center bg-white p-4 lg:col-span-7">
            <div className="checkerboard-bg flex w-full items-center justify-center rounded-2xl border-[2.5px] border-[#3B1F16] p-3">
              <canvas ref={previewRef} className="max-h-[460px] max-w-full rounded-lg" />
            </div>
          </div>
        </div>
      ) : (
        /* Tab 2: opentype.js Font Extraction & Inspector */
        <div className="comic-card space-y-5 bg-white p-6">
          <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-5 sm:flex-row">
            <div>
              <h2 className="font-display text-xl font-extrabold text-[#3B1F16]">
                Local Font Inspector &amp; SVG Outline Extractor
              </h2>
              <p className="text-xs font-bold text-[#5C3629] sm:text-sm">
                Upload any .ttf, .otf, or .woff font to inspect OpenType tables, font metrics, browse glyphs, and export crisp SVG vector outlines!
              </p>
            </div>
            <label className="comic-btn comic-btn-primary shrink-0 cursor-pointer text-sm">
              <Upload className="h-4 w-4" /> Upload .TTF / .OTF / .WOFF
              <input
                type="file"
                accept=".ttf,.otf,.woff"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleCustomFontUpload(f);
                }}
              />
            </label>
          </div>

          {fontError && (
            <p className="rounded-xl border-2 border-[#3B1F16] bg-[#FEF3C7] p-3 text-xs font-bold text-[#92400E]">
              {fontError}
            </p>
          )}

          {inspection ? (
            <div className="space-y-6">
              {/* Metadata & Metrics Grid */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ['Family', `${inspection.familyName} (${inspection.subfamilyName})`],
                  ['Version', inspection.version],
                  ['Metrics', `UPM: ${inspection.unitsPerEm} • Asc: ${inspection.ascender} • Desc: ${inspection.descender}`],
                  ['Glyphs & Tables', `${inspection.numGlyphs} glyphs • ${inspection.tableNames.length} OpenType tables`],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
                    <p className="font-display text-[11px] font-extrabold uppercase text-[#FF5470]">{k}</p>
                    <p className="mt-0.5 text-xs font-extrabold text-[#3B1F16]">{v}</p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <span className="text-xs font-extrabold">OpenType Tables:</span>
                {inspection.tableNames.map((t) => (
                  <span key={t} className="rounded-md border border-[#3B1F16] bg-[#FFD23F] px-2 py-0.5 font-mono text-[11px] font-bold">
                    {t}
                  </span>
                ))}
              </div>

              {/* Text-to-SVG Vector Outlines */}
              <div className="space-y-3 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF8D6] p-4">
                <p className="font-display text-sm font-extrabold">Convert Any Text to Pure SVG Vector Paths</p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={inspectorText}
                    onChange={(e) => setInspectorText(e.target.value)}
                    className="comic-input flex-1 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const svg = textToVectorSvg(inspection.font, inspectorText, 96, '#3B1F16', '#FF5470', 2);
                      downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${inspection.familyName}-outlines.svg`);
                    }}
                    className="comic-btn comic-btn-primary text-xs"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Text as SVG Outlines
                  </button>
                </div>
                {(() => {
                  const vec = textToVectorData(inspection.font, inspectorText, 76, 1.5);
                  return (
                    <div className="overflow-x-auto rounded-xl border-2 border-[#3B1F16] bg-white p-3">
                      <svg viewBox={vec.viewBox} width={vec.width} height={vec.height} className="max-w-full">
                        <path d={vec.pathData} fill="#3B1F16" stroke="#FF5470" strokeWidth={1.5} strokeLinejoin="round" />
                      </svg>
                    </div>
                  );
                })()}
              </div>

              {/* Interactive Glyph Map */}
              <div className="grid gap-4 lg:grid-cols-12">
                <div className="lg:col-span-8">
                  <p className="mb-2 font-display text-sm font-extrabold">
                    Character / Glyph Map (Showing {inspection.glyphs.length} of {inspection.numGlyphs})
                  </p>
                  <div className="grid max-h-[340px] grid-cols-6 gap-2 overflow-y-auto pr-1 sm:grid-cols-8">
                    {inspection.glyphs.map((g) => (
                      <button
                        key={g.index}
                        type="button"
                        onClick={() => setSelectedGlyph(g)}
                        className={`flex flex-col items-center justify-center rounded-xl border-2 border-[#3B1F16] p-2 transition-colors ${
                          selectedGlyph?.index === g.index ? 'bg-[#FFB8D9]' : 'bg-[#FFF9F2] hover:bg-[#FFF0F6]'
                        }`}
                      >
                        <svg viewBox={g.viewBox} className="h-8 w-8">
                          <path d={g.pathData} fill="#3B1F16" />
                        </svg>
                        <span className="mt-1 truncate text-[10px] font-bold">{g.char || g.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {selectedGlyph && (
                  <div className="comic-card-pink flex flex-col items-center justify-between p-4 text-center lg:col-span-4">
                    <div>
                      <p className="font-display text-sm font-extrabold">
                        Glyph #{selectedGlyph.index}: {selectedGlyph.name}
                      </p>
                      <p className="text-xs font-bold text-[#6B4436]">
                        {selectedGlyph.unicode ? `U+${selectedGlyph.unicode.toString(16).toUpperCase().padStart(4, '0')}` : 'Unencoded'} • Advance: {selectedGlyph.advanceWidth}
                      </p>
                    </div>
                    <svg viewBox={selectedGlyph.viewBox} className="my-3 h-36 w-36 rounded-2xl border-2 border-[#3B1F16] bg-white p-2">
                      <path d={selectedGlyph.pathData} fill="#3B1F16" />
                    </svg>
                    <div className="flex w-full gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          downloadBlob(
                            new Blob([glyphToSvg(selectedGlyph)], { type: 'image/svg+xml' }),
                            `glyph-${selectedGlyph.name || selectedGlyph.index}.svg`
                          )
                        }
                        className="comic-btn comic-btn-yellow flex-1 py-1.5 text-xs"
                      >
                        SVG
                      </button>
                      <button
                        type="button"
                        onClick={() => exportGlyphPng(selectedGlyph)}
                        className="comic-btn comic-btn-green flex-1 py-1.5 text-xs"
                      >
                        PNG
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-center text-sm font-bold text-[#6B4436]">
              Drop or select any local .ttf, .otf, or .woff font file above to inspect its internals and extract SVG glyphs!
            </p>
          )}
        </div>
      )}
    </div>
  );
};
