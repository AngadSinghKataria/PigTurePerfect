import React, { useEffect, useRef, useState } from 'react';
import { Search, Sparkles, X } from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import { commandRegistry } from '@/lib/studio/registries';

interface CommandPaletteModalProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({ engine, snap }) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = commandRegistry.search(query, 'pro');

  useEffect(() => {
    if (snap.commandPaletteOpen) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [snap.commandPaletteOpen]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!snap.commandPaletteOpen) return null;

  const runSelected = (idx: number) => {
    const cmd = results[idx];
    if (!cmd) return;
    engine.executeCommand(cmd.id);
  };

  return (
    <div
      data-studio-command-palette
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#3B1F16]/45 p-3 pt-16 backdrop-blur-[2px]"
      onClick={() => engine.setCommandPaletteOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="PigTure Studio Command Palette"
        className="comic-card w-full max-w-xl overflow-hidden bg-white p-3 sm:p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 rounded-xl border-2 border-[#3B1F16] bg-[#FFF9F2] px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-[#FF5470]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runSelected(activeIdx);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                engine.setCommandPaletteOpen(false);
              }
            }}
            placeholder='Try "4K", "before after", "crop", "text", "psd", or "pro"...'
            className="min-w-0 flex-1 bg-transparent text-sm font-bold text-[#3B1F16] outline-none"
            data-command-palette-input
          />
          <button
            type="button"
            onClick={() => engine.setCommandPaletteOpen(false)}
            className="rounded-lg border border-[#3B1F16]/30 bg-white p-1 hover:bg-[#FFF0F6]"
            aria-label="Close command palette"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-2 max-h-80 space-y-1 overflow-y-auto pr-0.5">
          {results.length === 0 ? (
            <p className="py-8 text-center text-xs font-bold text-[#6B4436]">
              No matching tool or action found. Try searching &ldquo;new&rdquo;, &ldquo;cutout&rdquo;, or &ldquo;export&rdquo;!
            </p>
          ) : (
            results.map((cmd, idx) => {
              const selected = idx === activeIdx;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => runSelected(idx)}
                  data-command-id={cmd.id}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border-2 px-3 py-2 text-left transition-colors ${
                    selected
                      ? 'border-[#3B1F16] bg-[#FFD23F] shadow-[2px_2px_0_#3B1F16]'
                      : 'border-transparent bg-[#FFF9F2] hover:border-[#3B1F16]/30'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-md border border-[#3B1F16]/30 bg-white px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[#FF5470]">
                        {cmd.category}
                      </span>
                      <span className="truncate font-display text-xs font-extrabold text-[#3B1F16]">
                        {cmd.label}
                      </span>
                    </div>
                    {cmd.subtitle && (
                      <p className="mt-0.5 truncate text-[11px] font-semibold text-[#5C3629]">
                        {cmd.subtitle}
                      </p>
                    )}
                  </div>
                  {cmd.shortcut && (
                    <kbd className="shrink-0 rounded-lg border border-[#3B1F16] bg-white px-1.5 py-0.5 text-[10px] font-extrabold">
                      {cmd.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#3B1F16]/10 pt-2 text-[10px] font-bold text-[#6B4436]">
          <span className="inline-flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-[#FF5470]" /> Plain English &amp; Photoshop terms both work!
          </span>
          <span>↑↓ Navigate • Enter Run • Esc Close</span>
        </div>
      </div>
    </div>
  );
};
