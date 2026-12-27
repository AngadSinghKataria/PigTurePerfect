import React, { useRef, useState } from 'react';
import { Upload, Sparkles, ShieldCheck } from 'lucide-react';
import type { SamplePreset } from '@/lib/sampleImages';
import { createSampleCanvas } from '@/lib/sampleImages';

interface ImageDropzoneProps {
  onImageLoaded: (canvas: HTMLCanvasElement, filename: string, file?: File) => void;
  onMultipleFiles?: (files: File[]) => void;
  multiple?: boolean;
  samplePreset?: SamplePreset;
  sampleLabel?: string;
  compact?: boolean;
  accept?: string;
}

export const ImageDropzone: React.FC<ImageDropzoneProps> = ({
  onImageLoaded,
  onMultipleFiles,
  multiple = false,
  samplePreset = 'barn-portrait',
  sampleLabel = 'Try 1-Click Sample Image',
  compact = false,
  accept = 'image/*',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const files = Array.from(fileList);
    if (multiple && onMultipleFiles) {
      onMultipleFiles(files);
    }

    const first = files[0];
    try {
      const url = URL.createObjectURL(first);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode this image file in browser.'));
        el.src = url;
      });
      URL.revokeObjectURL(url);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      onImageLoaded(c, first.name, first);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load image.');
    }
  };

  const handleSample = () => {
    setError(null);
    const c = createSampleCanvas(samplePreset);
    onImageLoaded(c, `pigture-${samplePreset}.png`);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={`comic-card relative flex flex-col items-center justify-center text-center transition-colors ${
        compact ? 'p-4' : 'p-7 md:p-10'
      } ${dragging ? 'bg-[#FFE4F0] ring-4 ring-[#FF5470]' : 'bg-[#FFF9F2]'}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border-[3px] border-[#3B1F16] bg-[#FFB8D9] shadow-[3px_3px_0_#3B1F16]">
        <Upload className="h-7 w-7 text-[#3B1F16]" />
      </div>

      <p className="font-display text-lg font-bold text-[#3B1F16] md:text-xl">
        {multiple ? 'Drop one or more images here!' : 'Drop your image right here!'}
      </p>
      <p className="mt-1 max-w-md text-sm font-semibold text-[#6B4436]">
        PNG, JPEG, WebP, GIF, BMP — processed 100% locally in your browser. Zero uploads, ever.
      </p>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="comic-btn comic-btn-primary text-sm"
        >
          <Upload className="h-4 w-4" />
          Choose {multiple ? 'Image(s)' : 'Image'}
        </button>

        <button
          type="button"
          onClick={handleSample}
          className="comic-btn comic-btn-yellow text-sm"
        >
          <Sparkles className="h-4 w-4" />
          {sampleLabel}
        </button>
      </div>

      <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border-2 border-[#3B1F16] bg-[#DCFCE7] px-3 py-1 text-xs font-bold text-[#14532D]">
        <ShieldCheck className="h-3.5 w-3.5" />
        100% On-Device Privacy • Files Never Leave Your Browser
      </div>

      {error && (
        <p className="mt-3 rounded-xl border-2 border-[#3B1F16] bg-[#FEE2E2] px-3 py-1.5 text-xs font-bold text-[#991B1B]">
          {error}
        </p>
      )}
    </div>
  );
};
