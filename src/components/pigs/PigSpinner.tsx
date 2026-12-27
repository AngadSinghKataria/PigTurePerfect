import React from 'react';

interface PigSpinnerProps {
  label?: string;
  progress?: number; // 0..100
}

export const PigSpinner: React.FC<PigSpinnerProps> = ({ label = 'Working our piggy magic right on your device...', progress }) => {
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-4">
      <div className="relative flex h-14 w-14 items-center justify-center">
        <svg
          className="h-14 w-14 animate-spin"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="32" cy="32" r="26" stroke="#FFB8D9" strokeWidth="6" />
          <path d="M32 6 A26 26 0 0 1 58 32" stroke="#FF5470" strokeWidth="6" strokeLinecap="round" />
        </svg>
        <svg className="absolute h-8 w-8" viewBox="0 0 40 30" aria-hidden="true">
          <ellipse cx="20" cy="15" rx="15" ry="11" fill="#FF85B3" stroke="#3B1F16" strokeWidth="2.5" />
          <ellipse cx="14.5" cy="15" rx="2.6" ry="4" fill="#3B1F16" />
          <ellipse cx="25.5" cy="15" rx="2.6" ry="4" fill="#3B1F16" />
        </svg>
      </div>
      <p className="font-display text-sm font-semibold text-[#3B1F16]">{label}</p>
      {typeof progress === 'number' && (
        <div className="h-4 w-56 overflow-hidden rounded-full border-2 border-[#3B1F16] bg-[#FFF0F6] shadow-[2px_2px_0_#3B1F16]">
          <div
            className="h-full bg-[#FF5470] transition-all duration-200"
            style={{ width: `${Math.max(4, Math.min(100, progress))}%` }}
          />
        </div>
      )}
    </div>
  );
};
