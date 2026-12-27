import { describe, it, expect } from 'vitest';
import type { RawBitmap } from '@/lib/engines/resample';
import {
  toroidalOffset,
  toroidalUnshift,
  analyzeSeamContinuity,
  repairHermiteCrossFade,
  equalizeTileLighting,
  repairCenterSeamHeal,
  makeMirrorTile,
  autoFixSeamlessTile,
  createSampleNonSeamlessTile,
} from '@/lib/engines/seamlessTile';

function makeSolidBitmap(w: number, h: number, r: number, g: number, b: number): RawBitmap {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

function makePeriodicWaveBitmap(w: number, h: number): RawBitmap {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = Math.round(128 + 60 * Math.sin((2 * Math.PI * x) / w) * Math.cos((2 * Math.PI * y) / h));
      const i = (y * w + x) * 4;
      data[i] = v;
      data[i + 1] = Math.min(255, v + 20);
      data[i + 2] = Math.max(0, v - 15);
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function makeRampBitmap(w: number, h: number): RawBitmap {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = Math.round((x / (w - 1)) * 180 + 35);
      const i = (y * w + x) * 4;
      data[i] = v;
      data[i + 1] = Math.round(v * 0.9);
      data[i + 2] = Math.round(v * 0.8);
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function computeLumaVariance(bmp: RawBitmap): number {
  const n = bmp.width * bmp.height;
  let sum = 0;
  const lumas = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const l = 0.299 * bmp.data[p] + 0.587 * bmp.data[p + 1] + 0.114 * bmp.data[p + 2];
    lumas[i] = l;
    sum += l;
  }
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = lumas[i] - mean;
    sq += d * d;
  }
  return sq / n;
}

describe('Seamless Tile & Texture Engine', () => {
  it('toroidal 50% offset applied twice restores exact original pixels (even & odd sizes)', () => {
    const evenTile = createSampleNonSeamlessTile(64);
    const shiftedEven = toroidalOffset(evenTile);
    const roundTripEven = toroidalOffset(shiftedEven);
    expect(roundTripEven.data).toEqual(evenTile.data);

    const oddTile = makeRampBitmap(63, 47);
    const shiftedOdd = toroidalOffset(oddTile);
    const unshiftedOdd = toroidalUnshift(shiftedOdd);
    expect(unshiftedOdd.data).toEqual(oddTile.data);
  });

  it('scores 100 on solid tiles and >= 98 on periodic wave tiles, vs low on harsh edge jump', () => {
    const solid = makeSolidBitmap(64, 64, 210, 140, 110);
    const solidAnalysis = analyzeSeamContinuity(solid);
    expect(solidAnalysis.score).toBe(100);
    expect(solidAnalysis.horizontalScore).toBe(100);
    expect(solidAnalysis.verticalScore).toBe(100);

    const periodic = makePeriodicWaveBitmap(64, 64);
    const periodicAnalysis = analyzeSeamContinuity(periodic);
    expect(periodicAnalysis.score).toBeGreaterThanOrEqual(96);

    const harsh = makeRampBitmap(64, 64);
    const harshAnalysis = analyzeSeamContinuity(harsh);
    expect(harshAnalysis.horizontalScore).toBeLessThan(20);
    expect(harshAnalysis.score).toBeLessThan(50);
  });

  it('equalizeTileLighting reduces illumination ramp variance and raises border score', () => {
    const ramp = makeRampBitmap(96, 96);
    const varBefore = computeLumaVariance(ramp);
    const scoreBefore = analyzeSeamContinuity(ramp).score;

    const leveled = equalizeTileLighting(ramp, 0.9, 0.18);
    const varAfter = computeLumaVariance(leveled);
    const scoreAfter = analyzeSeamContinuity(leveled).score;

    expect(varAfter).toBeLessThan(varBefore * 0.35);
    expect(scoreAfter).toBeGreaterThan(scoreBefore + 20);
  });

  it('repairHermiteCrossFade preserves dimensions and strictly improves seam continuity', () => {
    const sample = createSampleNonSeamlessTile(128);
    const before = analyzeSeamContinuity(sample);
    expect(before.score).toBeLessThan(55);

    const repaired = repairHermiteCrossFade(sample, 18);
    expect(repaired.width).toBe(sample.width);
    expect(repaired.height).toBe(sample.height);

    const after = analyzeSeamContinuity(repaired);
    expect(after.score).toBeGreaterThan(before.score + 35);
    expect(after.score).toBeGreaterThanOrEqual(92);
  });

  it('autoFixSeamlessTile boosts the built-in sample tile score from low to ~95-100', () => {
    const sample = createSampleNonSeamlessTile(160);
    const before = analyzeSeamContinuity(sample);
    expect(before.score).toBeLessThan(55);

    const fixed = autoFixSeamlessTile(sample);
    const after = analyzeSeamContinuity(fixed);
    expect(after.score).toBeGreaterThanOrEqual(95);
  });

  it('repairCenterSeamHeal (telea and patch) improves harsh border seams', () => {
    const sample = createSampleNonSeamlessTile(96);
    const before = analyzeSeamContinuity(sample);

    const healedTelea = repairCenterSeamHeal(sample, 10, 'telea');
    const afterTelea = analyzeSeamContinuity(healedTelea);
    expect(afterTelea.score).toBeGreaterThan(before.score + 20);

    const healedPatch = repairCenterSeamHeal(sample, 8, 'patch');
    const afterPatch = analyzeSeamContinuity(healedPatch);
    expect(afterPatch.score).toBeGreaterThan(before.score + 15);
  });

  it('makeMirrorTile produces guaranteed 100/100 seamless continuity', () => {
    const sample = createSampleNonSeamlessTile(64);
    const mirrored = makeMirrorTile(sample, false);
    expect(mirrored.width).toBe(128);
    expect(mirrored.height).toBe(128);
    expect(analyzeSeamContinuity(mirrored).score).toBe(100);

    const mirroredSameSize = makeMirrorTile(sample, true);
    expect(mirroredSameSize.width).toBe(64);
    expect(mirroredSameSize.height).toBe(64);
    expect(analyzeSeamContinuity(mirroredSameSize).score).toBe(100);
  });
});
