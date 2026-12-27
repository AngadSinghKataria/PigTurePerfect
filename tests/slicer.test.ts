import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import {
  allocateUniqueSliceFilenames,
  buildGridSlices,
  clampSliceRect,
  computeDragRect,
  createNewCustomSlice,
  findSliceAtPoint,
  nextUniqueSliceName,
  normalizeScales,
  pointerToCanvasPoint,
  removeCustomSlice,
  sanitizeFilename,
  toggleSliceScale,
  updateDividerPosition,
  updateSliceRectField,
  type CustomSlice,
} from '@/lib/engines/slicer';

describe('Asset Slicer — Drag & Slice Creation', () => {
  it('computes valid clamped rectangles in all 4 drag directions without relying on mutable refs', () => {
    // Top-left to bottom-right
    expect(computeDragRect({ x: 50, y: 60 }, { x: 250, y: 200 }, 800, 600)).toEqual({
      x: 50,
      y: 60,
      w: 200,
      h: 140,
    });
    // Bottom-right to top-left
    expect(computeDragRect({ x: 250, y: 200 }, { x: 50, y: 60 }, 800, 600)).toEqual({
      x: 50,
      y: 60,
      w: 200,
      h: 140,
    });
    // Top-right to bottom-left
    expect(computeDragRect({ x: 300, y: 40 }, { x: 100, y: 180 }, 800, 600)).toEqual({
      x: 100,
      y: 40,
      w: 200,
      h: 140,
    });
    // Bottom-left to top-right
    expect(computeDragRect({ x: 100, y: 180 }, { x: 300, y: 40 }, 800, 600)).toEqual({
      x: 100,
      y: 40,
      w: 200,
      h: 140,
    });
  });

  it('safely handles null/missing drag points, out-of-bounds drags, and sub-threshold clicks', () => {
    expect(computeDragRect(null, { x: 100, y: 100 }, 800, 600)).toBeNull();
    expect(computeDragRect({ x: 100, y: 100 }, null, 800, 600)).toBeNull();
    expect(computeDragRect({ x: Number.NaN, y: 10 }, { x: 100, y: 100 }, 800, 600)).toBeNull();
    expect(computeDragRect({ x: 10, y: 10 }, { x: 15, y: 15 }, 800, 600, 12)).toBeNull();

    // Dragging beyond canvas boundaries clamps inside [0..width, 0..height]
    expect(computeDragRect({ x: -120, y: -40 }, { x: 950, y: 720 }, 800, 600)).toEqual({
      x: 0,
      y: 0,
      w: 800,
      h: 600,
    });
  });

  it('maps pointer coordinates safely and guards against zero-sized DOM rects', () => {
    expect(
      pointerToCanvasPoint(150, 120, { left: 100, top: 100, width: 0, height: 200 }, 800, 600)
    ).toBeNull();
    expect(
      pointerToCanvasPoint(150, 150, { left: 100, top: 100, width: 200, height: 100 }, 800, 600)
    ).toEqual({ x: 200, y: 300 });
    // Out-of-bounds pointer clamps to canvas edges
    expect(
      pointerToCanvasPoint(50, 500, { left: 100, top: 100, width: 200, height: 100 }, 800, 600)
    ).toEqual({ x: 0, y: 600 });
  });

  it('creates staggered default slices with unique names even after deletions and on tiny images', () => {
    const s1 = createNewCustomSlice([], 800, 600, 'slice-1');
    const s2 = createNewCustomSlice([s1], 800, 600, 'slice-2');
    expect(s1.name).toBe('slice_1');
    expect(s2.name).toBe('slice_2');
    expect(s2.x).not.toBe(s1.x);

    // Deleting slice_1 and adding another picks slice_1 again without duplicating slice_2
    expect(nextUniqueSliceName([s2])).toBe('slice_1');

    // Tiny 1x1 image never produces zero dimensions
    const tiny = createNewCustomSlice([], 1, 1, 'slice-tiny');
    expect(tiny).toMatchObject({ x: 0, y: 0, w: 1, h: 1 });
  });
});

describe('Asset Slicer — Numeric Clamping, Scales & Selection/Deletion', () => {
  const baseSlice: CustomSlice = {
    id: 'slice-1',
    name: 'hero_banner',
    x: 100,
    y: 80,
    w: 200,
    h: 150,
    format: 'png',
    scales: [1, 2],
  };

  it('clamps empty, NaN, negative, Infinity, and out-of-bounds X/Y/W/H edits safely', () => {
    expect(updateSliceRectField(baseSlice, 'x', '', 800, 600).x).toBe(0);
    expect(updateSliceRectField(baseSlice, 'w', '', 800, 600).w).toBe(1);
    expect(updateSliceRectField(baseSlice, 'x', 'abc', 800, 600).x).toBe(0);
    expect(updateSliceRectField(baseSlice, 'y', Number.NaN, 800, 600).y).toBe(0);
    expect(updateSliceRectField(baseSlice, 'w', Number.POSITIVE_INFINITY, 800, 600).w).toBe(1);
    expect(updateSliceRectField(baseSlice, 'x', '-50', 800, 600).x).toBe(0);
    expect(updateSliceRectField(baseSlice, 'h', '-20', 800, 600).h).toBe(1);

    // Moving X near right edge automatically clamps W inside bounds
    const pushedRight = updateSliceRectField(baseSlice, 'x', '750', 800, 600);
    expect(pushedRight.x).toBe(750);
    expect(pushedRight.w).toBe(50);

    // Exceeding canvas width clamps X to max-1 and W to 1
    const wayPast = updateSliceRectField(baseSlice, 'x', '9999', 800, 600);
    expect(wayPast.x).toBe(799);
    expect(wayPast.w).toBe(1);

    expect(clampSliceRect({ x: Number.NaN, y: -10, w: 0, h: 9999 }, 500, 400)).toEqual({
      x: 0,
      y: 0,
      w: 1,
      h: 400,
    });
  });

  it('normalizes and toggles @1x/@2x/@3x scales without ever leaving scales empty', () => {
    expect(normalizeScales([])).toEqual([1]);
    expect(normalizeScales([3, 1, 99, 2, 1])).toEqual([1, 2, 3]);
    expect(toggleSliceScale([1], 1)).toEqual([1]); // cannot remove last scale
    expect(toggleSliceScale([1], 3)).toEqual([1, 3]);
    expect(toggleSliceScale([1, 2, 3], 2)).toEqual([1, 3]);
  });

  it('handles deleting selected, non-selected, and the final remaining slice cleanly', () => {
    const s1 = { ...baseSlice, id: 's1', name: 'one' };
    const s2 = { ...baseSlice, id: 's2', name: 'two' };
    const s3 = { ...baseSlice, id: 's3', name: 'three' };

    // Deleting non-selected keeps current selection
    const r1 = removeCustomSlice([s1, s2, s3], 's1', 's3');
    expect(r1.slices.map((s) => s.id)).toEqual(['s2', 's3']);
    expect(r1.selectedId).toBe('s3');

    // Deleting selected slice selects neighbor
    const r2 = removeCustomSlice([s1, s2, s3], 's2', 's2');
    expect(r2.slices.map((s) => s.id)).toEqual(['s1', 's3']);
    expect(r2.selectedId).toBe('s3');

    // Deleting last item while selected falls back to previous item
    const r3 = removeCustomSlice([s1, s2], 's2', 's2');
    expect(r3.slices.map((s) => s.id)).toEqual(['s1']);
    expect(r3.selectedId).toBe('s1');

    // Deleting the sole remaining slice returns empty list and null selection
    const r4 = removeCustomSlice([s1], 's1', 's1');
    expect(r4.slices).toEqual([]);
    expect(r4.selectedId).toBeNull();
  });

  it('finds top-most slice at a clicked point', () => {
    const back: CustomSlice = { ...baseSlice, id: 'back', x: 0, y: 0, w: 300, h: 300 };
    const front: CustomSlice = { ...baseSlice, id: 'front', x: 50, y: 50, w: 100, h: 100 };
    expect(findSliceAtPoint([back, front], { x: 80, y: 80 })?.id).toBe('front');
    expect(findSliceAtPoint([back, front], { x: 250, y: 250 })?.id).toBe('back');
    expect(findSliceAtPoint([back, front], { x: 400, y: 400 })).toBeNull();
  });
});

describe('Asset Slicer — Filename Sanitization, Deduplication & Grid Dividers', () => {
  it('sanitizes empty, path-traversal, Windows-reserved, and special-character slice names', () => {
    expect(sanitizeFilename('', 'slice_1')).toBe('slice_1');
    expect(sanitizeFilename('   ', 'slice_2')).toBe('slice_2');
    expect(sanitizeFilename('../../../etc/passwd')).toBe('etc_passwd');
    expect(sanitizeFilename('hero:banner*v2?<>|')).toBe('hero_banner_v2');
    expect(sanitizeFilename('CON')).toBe('slice_CON');
    expect(sanitizeFilename('my cool icon')).toBe('my_cool_icon');
  });

  it('allocates collision-free filenames across duplicate names (case-insensitive) and builds a valid ZIP', async () => {
    const used = new Set<string>();
    const e1 = allocateUniqueSliceFilenames('hero', 'png', [1, 2], used, 'slice_1');
    const e2 = allocateUniqueSliceFilenames('hero', 'png', [1, 2], used, 'slice_2');
    const e3 = allocateUniqueSliceFilenames('HERO', 'png', [1], used, 'slice_3');
    const e4 = allocateUniqueSliceFilenames('', 'jpeg', [1, 3], used, 'slice_4');
    const e5 = allocateUniqueSliceFilenames('../bad/name*?', 'webp', [2], used, 'slice_5');

    expect(e1.map((x) => x.filename)).toEqual(['hero.png', 'hero@2x.png']);
    expect(e2.map((x) => x.filename)).toEqual(['hero_2.png', 'hero_2@2x.png']);
    expect(e3.map((x) => x.filename)).toEqual(['HERO_3.png']);
    expect(e4.map((x) => x.filename)).toEqual(['slice_4.jpg', 'slice_4@3x.jpg']);
    expect(e5.map((x) => x.filename)).toEqual(['bad_name.webp'.replace('.webp', '@2x.webp')]);

    // Verify JSZip preserves every single allocated file without overwriting
    const zip = new JSZip();
    for (const entry of [...e1, ...e2, ...e3, ...e4, ...e5]) {
      zip.file(entry.filename, new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    }
    const zipBytes = await zip.generateAsync({ type: 'uint8array' });
    expect(zipBytes.byteLength).toBeGreaterThan(50);

    const parsed = await JSZip.loadAsync(zipBytes);
    expect(Object.keys(parsed.files).sort()).toEqual([
      'HERO_3.png',
      'bad_name@2x.webp',
      'hero.png',
      'hero@2x.png',
      'hero_2.png',
      'hero_2@2x.png',
      'slice_4.jpg',
      'slice_4@3x.jpg',
    ]);
  });

  it('builds valid non-zero grid slices even when dividers are unsorted or overlapping', () => {
    const tiles = buildGridSlices(600, 400, [0.7, 0.3, 0.3], [0.5, 0.5001, -0.2, 1.4]);
    expect(tiles.length).toBe(6); // 3 cols x 2 rows
    for (const t of tiles) {
      expect(t.w).toBeGreaterThanOrEqual(1);
      expect(t.h).toBeGreaterThanOrEqual(1);
      expect(t.x + t.w).toBeLessThanOrEqual(600);
      expect(t.y + t.h).toBeLessThanOrEqual(400);
    }

    expect(updateDividerPosition([0.33, 0.66], 0, -5)).toEqual([0.03, 0.66]);
    expect(updateDividerPosition([0.33, 0.66], 1, 5)).toEqual([0.33, 0.97]);
    expect(updateDividerPosition([0.33, 0.66], 0, Number.NaN)).toEqual([0.33, 0.66]);
  });
});
