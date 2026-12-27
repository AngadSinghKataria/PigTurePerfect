import { describe, it, expect } from 'vitest';
import type { RawBitmap } from '@/lib/engines/resample';
import {
  generateAspectBuckets,
  assignBucket,
  computeFocalCropRect,
  renderCroppedBucketBitmap,
  parseTags,
  dedupeTags,
  applyTriggerWord,
  addTagToCaption,
  removeTagFromCaption,
  bulkFindReplaceCaption,
  computeDHash,
  hammingDistance64,
  findNearDuplicates,
  buildSequentialFilename,
  buildMetadataJsonl,
  fileStem,
} from '@/lib/engines/datasetPrep';

function makePatternBitmap(w: number, h: number, variant: 'a' | 'a-bright' | 'b'): RawBitmap {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let val: number;
      if (variant === 'a') {
        val = Math.round(((x * 0.7 + y * 0.3) / (w + h)) * 220 + (x > w * 0.5 ? 25 : 0));
      } else if (variant === 'a-bright') {
        // Slightly brighter version of pattern A -> should yield near-identical dHash
        val = Math.min(255, Math.round(((x * 0.7 + y * 0.3) / (w + h)) * 220 + (x > w * 0.5 ? 25 : 0) + 12));
      } else {
        // Inverted radial pattern -> very different dHash
        const dx = x - w * 0.5;
        const dy = y - h * 0.5;
        val = Math.round(240 - Math.min(220, Math.hypot(dx, dy) * 3.5));
      }
      const i = (y * w + x) * 4;
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

describe('Dataset & LoRA Prep Studio Engine', () => {
  it('generates Kohya/SDXL buckets strictly divisible by 64 (or 32) and square mode', () => {
    const sdxlBuckets = generateAspectBuckets({
      mode: 'sdxl-1024',
      baseResolution: 1024,
      divisibleBy: 64,
    });
    expect(sdxlBuckets.length).toBeGreaterThan(8);
    for (const b of sdxlBuckets) {
      expect(b.width % 64).toBe(0);
      expect(b.height % 64).toBe(0);
    }
    expect(sdxlBuckets.some((b) => b.width === 1024 && b.height === 1024)).toBe(true);

    const step32 = generateAspectBuckets({
      mode: 'sd15-512',
      baseResolution: 512,
      divisibleBy: 32,
    });
    for (const b of step32) {
      expect(b.width % 32).toBe(0);
      expect(b.height % 32).toBe(0);
    }

    const square = generateAspectBuckets({
      mode: 'square',
      baseResolution: 768,
      divisibleBy: 64,
    });
    expect(square).toEqual([{ width: 768, height: 768, aspect: 1, label: '768×768' }]);
  });

  it('assignBucket minimizes aspect distortion and flags low-resolution upscaling (>1.25x)', () => {
    const cfg = { mode: 'sdxl-1024' as const, baseResolution: 1024 as const, divisibleBy: 64 as const };

    const landscape = assignBucket(1920, 1080, cfg);
    expect(landscape.bucket.width).toBeGreaterThan(landscape.bucket.height);
    expect(landscape.aspectDistortion).toBeLessThan(1.1);
    expect(landscape.isLowResWarning).toBe(false);

    const portrait = assignBucket(1080, 1920, cfg);
    expect(portrait.bucket.height).toBeGreaterThan(portrait.bucket.width);
    expect(portrait.aspectDistortion).toBeLessThan(1.1);

    const tiny = assignBucket(400, 400, cfg);
    expect(tiny.upscaleFactor).toBeGreaterThan(2);
    expect(tiny.isLowResWarning).toBe(true);
  });

  it('computeFocalCropRect clamps focal point and zoom strictly within source bounds', () => {
    const rectEdge = computeFocalCropRect(1200, 800, 1024, 1024, 0.0, 1.0, 1.5);
    expect(rectEdge.x).toBeGreaterThanOrEqual(0);
    expect(rectEdge.y).toBeGreaterThanOrEqual(0);
    expect(rectEdge.x + rectEdge.width).toBeLessThanOrEqual(1200.001);
    expect(rectEdge.y + rectEdge.height).toBeLessThanOrEqual(800.001);
    expect(rectEdge.width / rectEdge.height).toBeCloseTo(1, 4);

    const rectCorner = computeFocalCropRect(800, 1200, 1024, 768, 1.0, 0.0, 2.0);
    expect(rectCorner.x).toBeGreaterThanOrEqual(0);
    expect(rectCorner.y).toBeGreaterThanOrEqual(0);
    expect(rectCorner.x + rectCorner.width).toBeLessThanOrEqual(800.001);
    expect(rectCorner.y + rectCorner.height).toBeLessThanOrEqual(1200.001);
    expect(rectCorner.width / rectCorner.height).toBeCloseTo(1024 / 768, 3);
  });

  it('renderCroppedBucketBitmap outputs exact target bucket dimensions', () => {
    const src = makePatternBitmap(160, 120, 'a');
    const crop = computeFocalCropRect(160, 120, 64, 64, 0.6, 0.4, 1.2);
    const out = renderCroppedBucketBitmap(src, crop, 64, 64);
    expect(out.width).toBe(64);
    expect(out.height).toBe(64);
    expect(out.data.length).toBe(64 * 64 * 4);
  });

  it('parses, dedupes, applies trigger words, and runs bulk find-and-replace on captions', () => {
    const raw = '  cartoon pig,  barn studio , Cartoon Pig,  sunny day\n bright colors ';
    const parsed = parseTags(raw);
    expect(parsed).toEqual(['cartoon pig', 'barn studio', 'Cartoon Pig', 'sunny day', 'bright colors']);

    const deduped = dedupeTags(parsed);
    expect(deduped).toEqual(['cartoon pig', 'barn studio', 'sunny day', 'bright colors']);

    const prepended = applyTriggerWord(raw, 'ohwx_pig', 'prepend');
    expect(prepended).toBe('ohwx_pig, cartoon pig, barn studio, sunny day, bright colors');
    // Re-applying trigger word does not duplicate it
    expect(applyTriggerWord(prepended, 'ohwx_pig', 'prepend')).toBe(prepended);

    const appended = applyTriggerWord(prepended, 'ohwx_pig', 'append');
    expect(appended).toBe('cartoon pig, barn studio, sunny day, bright colors, ohwx_pig');

    const added = addTagToCaption(prepended, 'comic outlines');
    expect(added).toContain('comic outlines');
    const removed = removeTagFromCaption(added, 'barn studio');
    expect(removed).not.toContain('barn studio');

    const replaced = bulkFindReplaceCaption(prepended, 'sunny day', 'golden hour');
    expect(replaced).toContain('golden hour');
    expect(replaced).not.toContain('sunny day');
  });

  it('computes 64-bit dHash and flags identical/near-duplicate pairs while ignoring distinct images', () => {
    const imgA = makePatternBitmap(96, 96, 'a');
    const imgABright = makePatternBitmap(96, 96, 'a-bright');
    const imgB = makePatternBitmap(96, 96, 'b');

    const hA = computeDHash(imgA);
    const hABright = computeDHash(imgABright);
    const hB = computeDHash(imgB);

    expect(hA).toHaveLength(16);
    expect(hammingDistance64(hA, hA)).toBe(0);
    expect(hammingDistance64(hA, hABright)).toBeLessThanOrEqual(4);
    expect(hammingDistance64(hA, hB)).toBeGreaterThan(12);

    const dupes = findNearDuplicates([
      { id: '1', dHash: hA },
      { id: '2', dHash: hABright },
      { id: '3', dHash: hB },
    ]);
    expect(dupes).toHaveLength(1);
    expect(dupes[0].aId).toBe('1');
    expect(dupes[0].bId).toBe('2');
  });

  it('builds deterministic sequential filenames, file stems, and HuggingFace metadata.jsonl', () => {
    expect(buildSequentialFilename(0, 'png')).toBe('0001.png');
    expect(buildSequentialFilename(0, '.txt')).toBe('0001.txt');
    expect(buildSequentialFilename(11, 'webp', 'piggy lora')).toBe('piggy_lora_0012.webp');
    expect(fileStem('folder/My_Portrait.JPG')).toBe('my_portrait');

    const jsonl = buildMetadataJsonl([
      { file_name: '0001.png', text: 'piggy_style, barn studio' },
      { file_name: '0002.png', text: 'piggy_style, sunset pasture' },
    ]);
    const lines = jsonl.split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0])).toEqual({ file_name: '0001.png', text: 'piggy_style, barn studio' });
    expect(JSON.parse(lines[1])).toEqual({ file_name: '0002.png', text: 'piggy_style, sunset pasture' });
  });
});
