import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Circle,
  Download,
  FolderArchive,
  Play,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type { StudioEngine, StudioUISnapshot } from '@/lib/studio/engine';
import {
  createMacroStep,
  STARTER_MACRO_RECIPES,
} from '@/lib/studio/superpowers/macroEngine';
import type { StudioMacroRecipe } from '@/lib/studio/types';

interface MacroPanelProps {
  engine: StudioEngine;
  snap: StudioUISnapshot;
}

export const MacroPanel: React.FC<MacroPanelProps> = ({ engine, snap }) => {
  const [selectedBatchRecipeId, setSelectedBatchRecipeId] = useState<string>(
    STARTER_MACRO_RECIPES[0].id
  );
  const [batchFormat, setBatchFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; file: string } | null>(
    null
  );
  const [expandedRecipeId, setExpandedRecipeId] = useState<string | null>(
    STARTER_MACRO_RECIPES[0].id
  );
  const [importError, setImportError] = useState<string | null>(null);

  const savedMacros = snap.doc.savedMacros ?? [];
  const allRecipes: StudioMacroRecipe[] = [...savedMacros, ...STARTER_MACRO_RECIPES];
  const selectedBatchRecipe =
    allRecipes.find((r) => r.id === selectedBatchRecipeId) ?? STARTER_MACRO_RECIPES[0];

  const handleImportRecipe = async (file: File) => {
    setImportError(null);
    try {
      const text = await file.text();
      const imported = engine.importMacroRecipeJson(text);
      setExpandedRecipeId(imported.id);
      setSelectedBatchRecipeId(imported.id);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not import recipe file.');
    }
  };

  const handleRunBatch = async () => {
    if (batchFiles.length === 0) return;
    setBatchProgress({ done: 0, total: batchFiles.length, file: batchFiles[0].name });
    try {
      await engine.batchApplyMacroToFiles(
        batchFiles,
        selectedBatchRecipe,
        batchFormat,
        0.92,
        (done, total, file) => setBatchProgress({ done, total, file })
      );
    } finally {
      setTimeout(() => setBatchProgress(null), 1200);
    }
  };

  return (
    <div
      data-macro-panel
      className="max-h-[680px] space-y-3 overflow-y-auto pr-0.5 text-xs"
    >
      {/* 1. 1-Click Macro / Recipe Recorder */}
      <div className="space-y-2.5 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF0F6] p-3">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
            <Sparkles className="h-4 w-4 text-[#FF5470]" /> Macro Recipe Recorder
          </p>
          <label
            data-macro-import
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-white px-2 py-0.5 text-[10px] font-extrabold hover:bg-[#FFD23F]"
            title="Import a portable .pigrecipe.json file"
          >
            <Upload className="h-3 w-3" /> Import
            <input
              type="file"
              accept=".json,.pigrecipe.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportRecipe(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <p className="text-[11px] font-semibold text-[#5C3629]">
          Record adjustments, filters, styles, color swaps, watermarks, or crops — replay in 1 click or batch-apply to a whole folder of photos!
        </p>

        {importError && (
          <p className="rounded-xl border border-[#BE123C] bg-[#FFE4E6] px-2.5 py-1.5 text-[10px] font-extrabold text-[#BE123C]">
            {importError}
          </p>
        )}

        {!snap.macroRecording ? (
          <button
            type="button"
            data-macro-record-start
            onClick={() => engine.startMacroRecording()}
            className="comic-btn comic-btn-primary w-full py-1.5 text-xs"
          >
            <Circle className="h-3.5 w-3.5 fill-current" /> Start Recording New Recipe
          </button>
        ) : (
          <div
            data-macro-recording-box
            className="space-y-2 rounded-xl border-2 border-[#FF5470] bg-white p-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FF5470] px-2 py-0.5 text-[10px] font-extrabold text-white">
                <Circle className="h-2.5 w-2.5 animate-pulse fill-current" /> REC
              </span>
              <input
                type="text"
                value={snap.recordingDraft?.name ?? ''}
                onChange={(e) => engine.updateRecordingDraftName(e.target.value)}
                placeholder="Recipe name..."
                className="comic-input min-w-0 flex-1 py-0.5 text-[11px] font-bold"
              />
            </div>

            {/* Quick Manual Step Adders while recording */}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() =>
                  engine.addManualMacroStep(
                    'draft',
                    createMacroStep('add-adjustment', 'Color Pop (+28 Vibrance)', {
                      name: 'Recipe Color Pop',
                      adjustment: { type: 'vibrance', params: { vibrance: 28, saturation: 8 } },
                    })
                  )
                }
                className="inline-flex items-center gap-0.5 rounded-lg border border-[#3B1F16] bg-[#FFF8D6] px-1.5 py-0.5 text-[9px] font-extrabold hover:bg-[#FFD23F]"
              >
                <Plus className="h-2.5 w-2.5" /> Color Pop
              </button>
              <button
                type="button"
                onClick={() =>
                  engine.addManualMacroStep(
                    'draft',
                    createMacroStep('add-smart-filter', 'Soft Edge Vignette (34%)', {
                      filterKind: 'vignette',
                      filterParams: { strength: 34, midpoint: 55, feather: 55 },
                    })
                  )
                }
                className="inline-flex items-center gap-0.5 rounded-lg border border-[#3B1F16] bg-[#FFF8D6] px-1.5 py-0.5 text-[9px] font-extrabold hover:bg-[#FFD23F]"
              >
                <Plus className="h-2.5 w-2.5" /> Vignette
              </button>
              <button
                type="button"
                onClick={() =>
                  engine.addManualMacroStep(
                    'draft',
                    createMacroStep('add-text-watermark', 'Corner Watermark', {
                      name: 'Watermark',
                      text: '© PigTure Studio',
                      fontSizeRatio: 0.05,
                      fillColor: '#FFFFFF',
                      strokeColor: '#3B1F16',
                      strokeWidth: 3,
                      position: 'bottom-right',
                      opacity: 75,
                    })
                  )
                }
                className="inline-flex items-center gap-0.5 rounded-lg border border-[#3B1F16] bg-[#FFF8D6] px-1.5 py-0.5 text-[9px] font-extrabold hover:bg-[#FFD23F]"
              >
                <Plus className="h-2.5 w-2.5" /> Watermark
              </button>
            </div>

            {/* Live Recorded Step List */}
            {snap.recordingDraft && snap.recordingDraft.steps.length > 0 ? (
              <div className="space-y-1">
                {snap.recordingDraft.steps.map((step, idx) => (
                  <div
                    key={step.id}
                    data-recorded-step={step.id}
                    className="flex items-center justify-between gap-1 rounded-lg border border-[#3B1F16]/40 bg-[#FFF9F2] px-2 py-1 text-[10px]"
                  >
                    <label className="flex min-w-0 flex-1 items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={step.enabled}
                        onChange={(e) =>
                          engine.updateMacroStep('draft', step.id, { enabled: e.target.checked })
                        }
                        className="accent-[#FF5470]"
                      />
                      <span className="truncate font-bold text-[#3B1F16]">
                        {idx + 1}. {step.label}
                      </span>
                    </label>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => engine.moveMacroStep('draft', step.id, 'up')}
                        className="rounded p-0.5 hover:bg-[#FFD23F] disabled:opacity-30"
                        aria-label="Move step up"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === snap.recordingDraft!.steps.length - 1}
                        onClick={() => engine.moveMacroStep('draft', step.id, 'down')}
                        className="rounded p-0.5 hover:bg-[#FFD23F] disabled:opacity-30"
                        aria-label="Move step down"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => engine.deleteMacroStep('draft', step.id)}
                        className="rounded p-0.5 text-[#FF5470] hover:bg-[#FFE4E6]"
                        aria-label="Delete step"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[10px] font-bold text-[#6B4436]">
                Now apply any edit (or click a quick + button above) — every step appears here!
              </p>
            )}

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                data-macro-record-stop
                onClick={() => {
                  const saved = engine.stopMacroRecording(true);
                  if (saved && saved.steps.length > 0) {
                    setExpandedRecipeId(saved.id);
                    setSelectedBatchRecipeId(saved.id);
                  }
                }}
                className="comic-btn comic-btn-green py-1 text-[11px]"
              >
                <Square className="h-3 w-3 fill-current" /> Stop &amp; Save
              </button>
              <button
                type="button"
                onClick={() => engine.cancelMacroRecording()}
                className="comic-btn comic-btn-white py-1 text-[11px]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 2. Starter & Saved Recipes */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#FFF9F2] p-3">
        <p className="font-display text-xs font-extrabold text-[#3B1F16]">
          1-Click Recipes ({allRecipes.length})
        </p>

        <div className="space-y-1.5">
          {allRecipes.map((recipe) => {
            const isCustom = recipe.category === 'Custom';
            const isExpanded = expandedRecipeId === recipe.id;
            return (
              <div
                key={recipe.id}
                data-macro-card={recipe.id}
                className="space-y-1.5 rounded-xl border-2 border-[#3B1F16] bg-white p-2"
              >
                <div className="flex items-start justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => setExpandedRecipeId(isExpanded ? null : recipe.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="font-display text-xs font-extrabold text-[#3B1F16]">
                        {recipe.name}
                      </span>
                      {recipe.badge && (
                        <span className="rounded-md border border-[#3B1F16] bg-[#FFD23F] px-1.5 py-0.2 text-[9px] font-extrabold">
                          {recipe.badge}
                        </span>
                      )}
                      <span className="text-[9px] font-bold text-[#6B4436]">
                        {recipe.steps.length} steps
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] font-semibold text-[#5C3629]">
                      {recipe.description}
                    </p>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      data-macro-replay={recipe.id}
                      onClick={() => engine.replayMacro(recipe)}
                      className="inline-flex items-center gap-1 rounded-lg border-2 border-[#3B1F16] bg-[#57CC99] px-2 py-1 text-[10px] font-extrabold hover:bg-[#4ADE80]"
                      title={`Replay "${recipe.name}" on current canvas`}
                    >
                      <Play className="h-3 w-3 fill-current" /> Run
                    </button>
                    <button
                      type="button"
                      data-macro-export={recipe.id}
                      onClick={() => engine.exportMacroRecipeFile(recipe)}
                      className="rounded-lg border border-[#3B1F16] bg-[#FFF9F2] p-1 hover:bg-[#FFD23F]"
                      title="Export portable .pigrecipe.json"
                      aria-label={`Export ${recipe.name}`}
                    >
                      <Download className="h-3 w-3" />
                    </button>
                    {isCustom && (
                      <button
                        type="button"
                        onClick={() => engine.deleteSavedMacro(recipe.id)}
                        className="rounded-lg border border-[#3B1F16] bg-white p-1 text-[#FF5470] hover:bg-[#FFE4E6]"
                        title="Delete custom recipe"
                        aria-label={`Delete ${recipe.name}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="space-y-1 border-t border-[#3B1F16]/15 pt-1.5">
                    {recipe.steps.map((step, idx) => (
                      <div
                        key={step.id}
                        className="flex items-center justify-between gap-1 rounded-lg bg-[#FFF9F2] px-2 py-1 text-[10px]"
                      >
                        <span className="min-w-0 truncate font-bold text-[#3B1F16]">
                          {idx + 1}. {step.label}
                        </span>
                        {isCustom && (
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => engine.moveMacroStep(recipe.id, step.id, 'up')}
                              className="rounded p-0.5 hover:bg-[#FFD23F] disabled:opacity-30"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === recipe.steps.length - 1}
                              onClick={() => engine.moveMacroStep(recipe.id, step.id, 'down')}
                              className="rounded p-0.5 hover:bg-[#FFD23F] disabled:opacity-30"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => engine.deleteMacroStep(recipe.id, step.id)}
                              className="rounded p-0.5 text-[#FF5470]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Batch Apply to Multiple Dropped Local Photos (ZIP) */}
      <div className="space-y-2 rounded-2xl border-2 border-[#3B1F16] bg-[#E0F2FE] p-3">
        <p className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#3B1F16]">
          <FolderArchive className="h-4 w-4 text-[#0284C7]" /> Batch Apply to Multiple Photos
        </p>
        <p className="text-[10px] font-semibold text-[#5C3629]">
          Drop a whole set of local photos, pick any recipe, and download a neat ZIP — 100% private in your browser!
        </p>

        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={selectedBatchRecipe.id}
            onChange={(e) => setSelectedBatchRecipeId(e.target.value)}
            className="comic-input min-w-0 py-1 text-[11px] font-bold"
            aria-label="Choose recipe for batch"
          >
            {allRecipes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <select
            value={batchFormat}
            onChange={(e) => setBatchFormat(e.target.value as 'png' | 'jpeg' | 'webp')}
            className="comic-input min-w-0 py-1 text-[11px] font-bold"
            aria-label="Choose batch output format"
          >
            <option value="png">PNG (Lossless)</option>
            <option value="jpeg">JPG (Small Photo)</option>
            <option value="webp">WebP (Web)</option>
          </select>
        </div>

        <label
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const dropped = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
            if (dropped.length > 0) setBatchFiles(dropped);
          }}
          className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#3B1F16] bg-white/90 px-3 py-3 text-center hover:bg-[#FFF8D6]"
        >
          <Upload className="h-4 w-4 text-[#FF5470]" />
          <span className="text-[11px] font-extrabold text-[#3B1F16]">
            {batchFiles.length > 0
              ? `${batchFiles.length} photo${batchFiles.length === 1 ? '' : 's'} queued — click to change`
              : 'Drop local photos here or click to pick multiple'}
          </span>
          <input
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              if (picked.length > 0) setBatchFiles(picked);
              e.target.value = '';
            }}
          />
        </label>

        {batchProgress && (
          <div className="space-y-1">
            <p className="truncate text-[10px] font-extrabold text-[#3B1F16]">
              Processing {batchProgress.done}/{batchProgress.total}: {batchProgress.file}
            </p>
            <div className="h-2 overflow-hidden rounded-full border border-[#3B1F16] bg-white">
              <div
                className="h-full bg-[#57CC99] transition-all"
                style={{
                  width: `${Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        <button
          type="button"
          data-macro-batch-run
          disabled={batchFiles.length === 0 || batchProgress !== null}
          onClick={() => void handleRunBatch()}
          className="comic-btn comic-btn-yellow w-full py-1.5 text-xs disabled:opacity-50"
        >
          <FolderArchive className="h-3.5 w-3.5" />
          {batchProgress
            ? 'Packing ZIP...'
            : `Apply "${selectedBatchRecipe.name}" & Download ZIP`}
        </button>
      </div>
    </div>
  );
};
