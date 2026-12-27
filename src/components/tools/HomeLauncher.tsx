import React, { useRef, useState } from 'react';
import { Upload, Sparkles, ArrowRight, ShieldCheck } from 'lucide-react';
import { TOOLS } from '@/data/tools';
import { withBase } from '@/lib/paths';
import { savePendingImage } from '@/lib/pendingImage';
import { createSampleBlob } from '@/lib/sampleImages';

export const HomeLauncher: React.FC = () => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<Blob | null>(null);

  const stageFile = (blob: Blob, name: string) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(blob));
    setFileName(name);
    setSelectedFile(blob);
  };

  const launchTool = async (slug: string) => {
    if (selectedFile && fileName) {
      await savePendingImage(selectedFile, fileName);
    }
    window.location.href = withBase(`${slug}/`);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) stageFile(f, f.name);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`comic-card p-5 transition-colors md:p-6 ${
        dragging ? 'bg-[#FFE4F0] ring-4 ring-[#FF5470]' : 'bg-white'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) stageFile(f, f.name);
        }}
      />

      {!previewUrl ? (
        <div className="flex flex-col items-center justify-between gap-4 text-center sm:flex-row sm:text-left">
          <div>
            <p className="font-display text-lg font-extrabold text-[#3B1F16]">
              Quick Drop Image Launcher
            </p>
            <p className="mt-0.5 text-xs font-bold text-[#6B4436] sm:text-sm">
              Drop any photo here and jump straight into PigTure Studio or any specialized tool — stays 100% on your device!
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="comic-btn comic-btn-primary text-sm"
            >
              <Upload className="h-4 w-4" />
              Drop or Pick Photo
            </button>
            <button
              type="button"
              onClick={async () => {
                const blob = await createSampleBlob('barn-portrait');
                stageFile(blob, 'pigture-sample.png');
              }}
              className="comic-btn comic-btn-yellow text-sm"
            >
              <Sparkles className="h-4 w-4" />
              Use Sample Photo
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
            <div className="flex items-center gap-3">
              <img
                src={previewUrl}
                alt="Staged preview"
                className="h-16 w-16 rounded-xl border-[2.5px] border-[#3B1F16] object-cover shadow-[2px_2px_0_#3B1F16]"
              />
              <div>
                <p className="font-display text-base font-extrabold text-[#3B1F16]">
                  Ready to edit: {fileName}
                </p>
                <p className="inline-flex items-center gap-1 text-xs font-bold text-[#15803D]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Stored locally in browser memory — pick where to open it!
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => launchTool('studio')}
                className="comic-btn comic-btn-primary text-sm"
              >
                Open in PigTure Studio
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewUrl(null);
                  setSelectedFile(null);
                  setFileName(null);
                }}
                className="comic-btn comic-btn-white text-xs"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 border-t-2 border-[#3B1F16]/15 pt-3">
            {TOOLS.filter((t) => t.slug !== 'studio').map((t) => (
              <button
                key={t.slug}
                type="button"
                onClick={() => launchTool(t.slug)}
                className="comic-btn comic-btn-white px-3 py-1.5 text-xs"
              >
                {t.shortName} →
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
