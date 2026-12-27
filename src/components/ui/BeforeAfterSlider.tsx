import React, { useState } from 'react';

interface BeforeAfterSliderProps {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel?: string;
  afterLabel?: string;
  className?: string;
}

export const BeforeAfterSlider: React.FC<BeforeAfterSliderProps> = ({
  beforeUrl,
  afterUrl,
  beforeLabel = 'Before',
  afterLabel = 'After',
  className = '',
}) => {
  const [split, setSplit] = useState(50);

  return (
    <div className={`relative select-none overflow-hidden rounded-2xl border-[3px] border-[#3B1F16] checkerboard-bg shadow-[4px_4px_0_#3B1F16] ${className}`}>
      <img
        src={afterUrl}
        alt={afterLabel}
        className="block max-h-[520px] w-full object-contain"
        draggable={false}
      />
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
      >
        <img
          src={beforeUrl}
          alt={beforeLabel}
          className="block h-full max-h-[520px] w-full object-contain"
          draggable={false}
        />
      </div>

      {/* Divider line */}
      <div
        className="pointer-events-none absolute inset-y-0 z-10 w-1 bg-[#3B1F16]"
        style={{ left: `${split}%` }}
      >
        <div className="absolute top-1/2 -left-4 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border-[2.5px] border-[#3B1F16] bg-[#FFD23F] text-xs font-extrabold text-[#3B1F16] shadow-[2px_2px_0_#3B1F16]">
          ↔
        </div>
      </div>

      {/* Labels */}
      <span className="pointer-events-none absolute top-3 left-3 z-10 rounded-full border-2 border-[#3B1F16] bg-[#FFF9F2] px-2.5 py-0.5 font-display text-xs font-bold text-[#3B1F16]">
        {beforeLabel}
      </span>
      <span className="pointer-events-none absolute top-3 right-3 z-10 rounded-full border-2 border-[#3B1F16] bg-[#FF85B3] px-2.5 py-0.5 font-display text-xs font-bold text-[#3B1F16]">
        {afterLabel}
      </span>

      <input
        type="range"
        min={0}
        max={100}
        value={split}
        onChange={(e) => setSplit(Number(e.target.value))}
        aria-label="Compare before and after"
        className="absolute inset-0 z-20 h-full w-full cursor-ew-resize opacity-0"
      />
    </div>
  );
};
