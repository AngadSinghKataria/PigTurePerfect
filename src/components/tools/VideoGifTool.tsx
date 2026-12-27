import React, { useState } from 'react';
import JSZip from 'jszip';
import { Download, Film, Sparkles, Grid, Scissors, Plus, Trash2, Archive } from 'lucide-react';
import { usePendingImage } from '@/lib/usePendingImage';
import { bytesToBlob, canvasToBlob, downloadBlob, loadImageFromBlob } from '@/lib/download';
import { canvasToBitmap } from '@/lib/engines/formats';
import { buildSpriteSheet, encodeAnimatedGif, splitSpriteSheet } from '@/lib/engines/gifVideo';
import { createSampleCanvas } from '@/lib/sampleImages';

interface FrameItem {
  id: string;
  name: string;
  canvas: HTMLCanvasElement;
  url: string;
}

type MotionTab = 'gif' | 'video' | 'sprite' | 'splitter';

export const VideoGifTool: React.FC = () => {
  const [tab, setTab] = useState<MotionTab>('gif');
  const [frames, setFrames] = useState<FrameItem[]>([]);

  // GIF state
  const [fps, setFps] = useState(4);
  const [gifWidth, setGifWidth] = useState(480);
  const [gifUrl, setGifUrl] = useState<string | null>(null);
  const [gifBlob, setGifBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);

  // WebM Video state
  const [videoAspect, setVideoAspect] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const [secPerSlide, setSecPerSlide] = useState(2);
  const [transition, setTransition] = useState<'fade' | 'slide' | 'none'>('fade');
  const [kenBurns, setKenBurns] = useState(true);
  const [caption, setCaption] = useState('Made 100% locally in PigTure Perfect!');
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);
  const [videoStatus, setVideoStatus] = useState('');

  // Sprite Sheet state
  const [spriteCols, setSpriteCols] = useState(4);
  const [spriteFrameSize, setSpriteFrameSize] = useState(256);
  const [spriteUrl, setSpriteUrl] = useState<string | null>(null);
  const [spriteAtlasJson, setSpriteAtlasJson] = useState<string | null>(null);
  const [spriteCanvas, setSpriteCanvas] = useState<HTMLCanvasElement | null>(null);

  // Frame Splitter state
  const [splitSource, setSplitSource] = useState<HTMLCanvasElement | null>(null);
  const [splitCols, setSplitCols] = useState(2);
  const [splitRows, setSplitRows] = useState(2);
  const [splitResults, setSplitResults] = useState<Array<{ url: string; canvas: HTMLCanvasElement }>>([]);

  usePendingImage((c, name) => {
    setFrames((prev) => [...prev, { id: `f-${Date.now()}`, name, canvas: c, url: c.toDataURL('image/png') }]);
  });

  const loadSampleFrames = () => {
    const presets = ['barn-portrait', 'sunset-raw', 'pig-cutout', 'group-portrait'] as const;
    const loaded: FrameItem[] = presets.map((p, i) => {
      const c = createSampleCanvas(p, 640, 480);
      return { id: `sample-${i}-${Date.now()}`, name: `frame_${i + 1}.png`, canvas: c, url: c.toDataURL('image/png') };
    });
    setFrames(loaded);
  };

  const addFiles = async (files: File[]) => {
    const next: FrameItem[] = [];
    for (const f of files) {
      const img = await loadImageFromBlob(f);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d')!.drawImage(img, 0, 0);
      next.push({ id: `${Date.now()}-${Math.random()}`, name: f.name, canvas: c, url: c.toDataURL('image/png') });
    }
    setFrames((prev) => [...prev, ...next]);
  };

  const buildGif = async () => {
    if (frames.length === 0) return;
    setBusy(true);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const aspect = frames[0].canvas.height / frames[0].canvas.width;
      const w = gifWidth;
      const h = Math.max(32, Math.round(w * aspect));
      const delayMs = Math.round(1000 / Math.max(1, fps));
      const bitmaps = frames.map((f) => {
        const tmp = document.createElement('canvas');
        tmp.width = w;
        tmp.height = h;
        tmp.getContext('2d')!.drawImage(f.canvas, 0, 0, w, h);
        return { bitmap: canvasToBitmap(tmp), delayMs };
      });
      const bytes = encodeAnimatedGif(bitmaps, 192, 0);
      const blob = bytesToBlob(bytes, 'image/gif');
      if (gifUrl) URL.revokeObjectURL(gifUrl);
      setGifBlob(blob);
      setGifUrl(URL.createObjectURL(blob));
    } finally {
      setBusy(false);
    }
  };

  const recordWebmVideo = async () => {
    if (frames.length === 0) return;
    if (typeof MediaRecorder === 'undefined') {
      setVideoStatus('MediaRecorder API is not supported in this browser.');
      return;
    }
    setBusy(true);
    setVideoStatus('Rendering animation frames & recording WebM locally...');

    const dims = videoAspect === '16:9' ? [854, 480] : videoAspect === '9:16' ? [480, 854] : [600, 600];
    const canvas = document.createElement('canvas');
    canvas.width = dims[0];
    canvas.height = dims[1];
    const ctx = canvas.getContext('2d')!;

    const stream = canvas.captureStream(30);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const finished = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
    });
    recorder.start();

    const drawCover = (img: HTMLCanvasElement, zoom: number, offsetX: number, alpha: number) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      const scale = Math.max(canvas.width / img.width, canvas.height / img.height) * zoom;
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (canvas.width - dw) / 2 + offsetX, (canvas.height - dh) / 2, dw, dh);
      ctx.restore();
    };

    const slideMs = secPerSlide * 1000;
    const totalMs = frames.length * slideMs;
    const stepMs = 33; // ~30 fps
    const startTime = performance.now();

    for (let elapsed = 0; elapsed <= totalMs; elapsed += stepMs) {
      const idx = Math.min(frames.length - 1, Math.floor(elapsed / slideMs));
      const localT = (elapsed - idx * slideMs) / slideMs;
      ctx.fillStyle = '#3B1F16';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const zoom = kenBurns ? 1 + localT * 0.14 : 1;
      const pan = kenBurns ? (localT - 0.5) * 28 : 0;
      drawCover(frames[idx].canvas, zoom, pan, 1);

      if (transition !== 'none' && localT > 0.78 && idx + 1 < frames.length) {
        const tr = (localT - 0.78) / 0.22;
        if (transition === 'fade') {
          drawCover(frames[idx + 1].canvas, 1, 0, tr);
        } else {
          drawCover(frames[idx + 1].canvas, 1, (1 - tr) * canvas.width, 1);
        }
      }

      if (caption.trim()) {
        ctx.save();
        ctx.fillStyle = 'rgba(59, 31, 22, 0.78)';
        ctx.fillRect(24, canvas.height - 68, canvas.width - 48, 44);
        ctx.fillStyle = '#FFD23F';
        ctx.font = 'bold 20px Fredoka, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(caption, canvas.width / 2, canvas.height - 46);
        ctx.restore();
      }

      const targetTime = startTime + elapsed;
      const wait = Math.max(4, targetTime - performance.now());
      await new Promise((r) => setTimeout(r, wait));
    }

    recorder.stop();
    const blob = await finished;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoBlob(blob);
    setVideoUrl(URL.createObjectURL(blob));
    setVideoStatus(`WebM video ready (${(blob.size / 1024).toFixed(1)} KB)!`);
    setBusy(false);
  };

  const generateSprite = () => {
    if (frames.length === 0) return;
    const res = buildSpriteSheet(
      frames.map((f) => ({ name: f.name, canvas: f.canvas })),
      spriteCols,
      spriteFrameSize,
      spriteFrameSize,
      2
    );
    setSpriteCanvas(res.canvas);
    setSpriteUrl(res.canvas.toDataURL('image/png'));
    setSpriteAtlasJson(JSON.stringify(res.atlas, null, 2));
  };

  const runSplitter = () => {
    if (!splitSource) return;
    const list = splitSpriteSheet(splitSource, splitCols, splitRows);
    setSplitResults(list.map((c) => ({ canvas: c, url: c.toDataURL('image/png') })));
  };

  const downloadSplitZip = async () => {
    const zip = new JSZip();
    for (let i = 0; i < splitResults.length; i++) {
      const blob = await canvasToBlob(splitResults[i].canvas, 'image/png');
      zip.file(`frame_${String(i + 1).padStart(3, '0')}.png`, blob);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, 'pigture-split-frames.zip');
  };

  return (
    <div className="space-y-6">
      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['gif', 'Animated GIF', Sparkles],
            ['video', 'WebM Video + Ken Burns', Film],
            ['sprite', 'Sprite Sheet + Atlas', Grid],
            ['splitter', 'Split Sheet / Frames', Scissors],
          ] as const
        ).map(([id, lbl, Icon]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`comic-btn text-xs ${tab === id ? 'comic-btn-primary' : 'comic-btn-white'}`}>
            <Icon className="h-4 w-4" /> {lbl}
          </button>
        ))}
      </div>

      {/* Shared Frame Sequencer (for GIF, Video, Sprite) */}
      {tab !== 'splitter' && (
        <div className="comic-card space-y-3 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-sm font-extrabold">Sequence Frames ({frames.length})</p>
            <div className="flex flex-wrap gap-2">
              <label className="comic-btn comic-btn-sky cursor-pointer px-3 py-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" /> Add Frame Images
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) addFiles(Array.from(e.target.files));
                    e.target.value = '';
                  }}
                />
              </label>
              <button type="button" onClick={loadSampleFrames} className="comic-btn comic-btn-yellow px-3 py-1.5 text-xs">
                <Sparkles className="h-3.5 w-3.5" /> Load 4-Frame Sample Sequence
              </button>
              {frames.length > 0 && (
                <button type="button" onClick={() => setFrames([])} className="comic-btn comic-btn-white px-2.5 py-1.5 text-xs">
                  Clear
                </button>
              )}
            </div>
          </div>

          {frames.length > 0 ? (
            <div className="flex gap-2.5 overflow-x-auto pb-2">
              {frames.map((f, idx) => (
                <div key={f.id} className="relative shrink-0 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-1.5 text-center">
                  <img src={f.url} alt={f.name} className="h-20 w-24 rounded-lg object-cover" />
                  <p className="mt-1 text-[10px] font-extrabold">#{idx + 1}</p>
                  <button
                    type="button"
                    onClick={() => setFrames((prev) => prev.filter((x) => x.id !== f.id))}
                    className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#3B1F16] bg-[#FF5470] text-white"
                    aria-label="Remove frame"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-xs font-bold text-[#6B4436]">
              Add 2+ images above or click “Load 4-Frame Sample Sequence” to create GIFs, WebM videos, or Sprite Sheets!
            </p>
          )}
        </div>
      )}

      {/* Tab 1: Animated GIF */}
      {tab === 'gif' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="comic-card space-y-4 bg-white p-5 lg:col-span-5">
            <h2 className="font-display text-lg font-extrabold">Animated GIF Settings (gifenc)</h2>
            <div>
              <label className="text-xs font-extrabold">Frame Rate: {fps} FPS ({Math.round(1000 / fps)}ms/frame)</label>
              <input type="range" min={1} max={15} value={fps} onChange={(e) => setFps(Number(e.target.value))} className="pig-slider mt-1" />
            </div>
            <div>
              <label className="text-xs font-extrabold">Output Width: {gifWidth}px</label>
              <input type="range" min={180} max={800} step={20} value={gifWidth} onChange={(e) => setGifWidth(Number(e.target.value))} className="pig-slider mt-1" />
            </div>
            <button type="button" onClick={buildGif} disabled={busy || frames.length === 0} className="comic-btn comic-btn-primary w-full py-2.5 text-sm">
              {busy ? 'Encoding GIF Palette...' : 'Generate Animated GIF'}
            </button>
            {gifBlob && (
              <button type="button" onClick={() => downloadBlob(gifBlob, 'pigture-animation.gif')} className="comic-btn comic-btn-green w-full py-2 text-sm">
                <Download className="h-4 w-4" /> Download GIF ({(gifBlob.size / 1024).toFixed(1)} KB)
              </button>
            )}
          </div>
          <div className="comic-card-pink flex min-h-[280px] items-center justify-center p-4 lg:col-span-7">
            {gifUrl ? (
              <img src={gifUrl} alt="Generated animated GIF" className="max-h-[420px] rounded-2xl border-[3px] border-[#3B1F16]" />
            ) : (
              <p className="font-display text-sm font-bold text-[#6B4436]">Click Generate Animated GIF to preview your looping animation!</p>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: WebM Video Recorder */}
      {tab === 'video' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="comic-card space-y-4 bg-white p-5 lg:col-span-5">
            <h2 className="font-display text-lg font-extrabold">WebM Slideshow &amp; Ken Burns Video</h2>
            <div className="grid grid-cols-3 gap-2">
              {(['16:9', '9:16', '1:1'] as const).map((a) => (
                <button key={a} type="button" onClick={() => setVideoAspect(a)} className={`comic-btn py-1.5 text-xs ${videoAspect === a ? 'comic-btn-yellow' : 'comic-btn-white'}`}>
                  {a}
                </button>
              ))}
            </div>
            <div>
              <label className="text-xs font-extrabold">Seconds per Slide: {secPerSlide}s</label>
              <input type="range" min={1} max={5} step={0.5} value={secPerSlide} onChange={(e) => setSecPerSlide(Number(e.target.value))} className="pig-slider mt-1" />
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(['fade', 'slide', 'none'] as const).map((tr) => (
                <button key={tr} type="button" onClick={() => setTransition(tr)} className={`rounded-xl border-2 border-[#3B1F16] py-1.5 text-xs font-extrabold capitalize ${transition === tr ? 'bg-[#FFB8D9]' : 'bg-white'}`}>
                  {tr}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={kenBurns} onChange={(e) => setKenBurns(e.target.checked)} className="h-4 w-4 accent-[#FF5470]" />
              Ken Burns Smooth Pan &amp; Zoom Motion
            </label>
            <input type="text" value={caption} onChange={(e) => setCaption(e.target.value)} className="comic-input w-full text-xs" placeholder="Optional bottom caption..." />
            <button type="button" onClick={recordWebmVideo} disabled={busy || frames.length === 0} className="comic-btn comic-btn-primary w-full py-2.5 text-sm">
              <Film className="h-4 w-4" /> {busy ? 'Recording WebM...' : 'Render & Record WebM Video'}
            </button>
            {videoStatus && <p className="text-xs font-bold text-[#5C3629]">{videoStatus}</p>}
            {videoBlob && (
              <button type="button" onClick={() => downloadBlob(videoBlob, 'pigture-video.webm')} className="comic-btn comic-btn-green w-full py-2 text-sm">
                <Download className="h-4 w-4" /> Download .WebM Video
              </button>
            )}
          </div>
          <div className="comic-card-pink flex min-h-[300px] items-center justify-center p-4 lg:col-span-7">
            {videoUrl ? (
              <video src={videoUrl} controls loop autoPlay muted className="max-h-[420px] rounded-2xl border-[3px] border-[#3B1F16]" />
            ) : (
              <p className="font-display text-sm font-bold text-[#6B4436]">Rendered WebM video will appear here for instant playback &amp; download!</p>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Sprite Sheet + JSON Atlas */}
      {tab === 'sprite' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="comic-card space-y-4 bg-white p-5 lg:col-span-5">
            <h2 className="font-display text-lg font-extrabold">Sprite Sheet &amp; JSON Atlas</h2>
            <div><label className="text-xs font-extrabold">Grid Columns: {spriteCols}</label><input type="range" min={1} max={8} value={spriteCols} onChange={(e) => setSpriteCols(Number(e.target.value))} className="pig-slider" /></div>
            <div><label className="text-xs font-extrabold">Tile Size: {spriteFrameSize}×{spriteFrameSize}px</label><input type="range" min={64} max={512} step={32} value={spriteFrameSize} onChange={(e) => setSpriteFrameSize(Number(e.target.value))} className="pig-slider" /></div>
            <button type="button" onClick={generateSprite} disabled={frames.length === 0} className="comic-btn comic-btn-primary w-full py-2.5 text-sm">
              Build Sprite Sheet &amp; Atlas
            </button>
            {spriteCanvas && spriteAtlasJson && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => downloadBlob(await canvasToBlob(spriteCanvas, 'image/png'), 'pigture-spritesheet.png')}
                  className="comic-btn comic-btn-green flex-1 py-2 text-xs"
                >
                  <Download className="h-3.5 w-3.5" /> Sheet PNG
                </button>
                <button
                  type="button"
                  onClick={() => downloadBlob(new Blob([spriteAtlasJson], { type: 'application/json' }), 'pigture-atlas.json')}
                  className="comic-btn comic-btn-yellow flex-1 py-2 text-xs"
                >
                  <Download className="h-3.5 w-3.5" /> JSON Atlas
                </button>
              </div>
            )}
          </div>
          <div className="comic-card-pink space-y-3 p-4 lg:col-span-7">
            {spriteUrl ? (
              <>
                <img src={spriteUrl} alt="Sprite Sheet" className="mx-auto max-h-64 rounded-xl border-2 border-[#3B1F16] bg-white" />
                <pre className="max-h-44 overflow-auto rounded-xl border-2 border-[#3B1F16] bg-[#2B1610] p-3 text-[11px] text-[#FFD23F]">
                  {spriteAtlasJson}
                </pre>
              </>
            ) : (
              <p className="py-12 text-center font-display text-sm font-bold text-[#6B4436]">Click Build Sprite Sheet to pack all frames and generate coordinates JSON!</p>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Sprite Sheet / Frame Splitter */}
      {tab === 'splitter' && (
        <div className="comic-card space-y-5 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-extrabold">Split Sprite Sheet into Individual PNG Frames</h2>
              <p className="text-xs font-bold text-[#5C3629]">Upload a sprite sheet (or use the one you just built) and extract every frame cleanly into a ZIP!</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="comic-btn comic-btn-sky cursor-pointer text-xs">
                Upload Sheet Image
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
                      setSplitSource(c);
                    }
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  const s = createSampleCanvas('barn-portrait', 640, 640);
                  setSplitSource(s);
                  setSplitCols(2);
                  setSplitRows(2);
                }}
                className="comic-btn comic-btn-yellow text-xs"
              >
                Use Sample 2×2 Sheet
              </button>
            </div>
          </div>

          {splitSource && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-4">
                <label className="text-xs font-extrabold">
                  Cols: <input type="number" min={1} max={12} value={splitCols} onChange={(e) => setSplitCols(Math.max(1, Number(e.target.value)))} className="comic-input ml-1 w-16 text-xs" />
                </label>
                <label className="text-xs font-extrabold">
                  Rows: <input type="number" min={1} max={12} value={splitRows} onChange={(e) => setSplitRows(Math.max(1, Number(e.target.value)))} className="comic-input ml-1 w-16 text-xs" />
                </label>
                <button type="button" onClick={runSplitter} className="comic-btn comic-btn-primary text-xs">
                  <Scissors className="h-3.5 w-3.5" /> Split into {splitCols * splitRows} Frames
                </button>
                {splitResults.length > 0 && (
                  <button type="button" onClick={downloadSplitZip} className="comic-btn comic-btn-green text-xs">
                    <Archive className="h-3.5 w-3.5" /> Download All Frames ZIP
                  </button>
                )}
              </div>

              {splitResults.length > 0 && (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                  {splitResults.map((r, i) => (
                    <div key={i} className="rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-1.5 text-center">
                      <img src={r.url} alt={`Frame ${i + 1}`} className="mx-auto max-h-24 rounded" />
                      <p className="mt-1 text-[10px] font-extrabold">Frame #{i + 1}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
