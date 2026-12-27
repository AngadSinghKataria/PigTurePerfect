import type { RawBitmap } from './resample';
import { resampleBitmap } from './resample';

export type MarketplaceId =
  | 'amazon-main'
  | 'amazon-secondary'
  | 'etsy'
  | 'shopify'
  | 'ebay'
  | 'walmart'
  | 'google-merchant'
  | 'poshmark-mercari';

export interface MarketplaceRuleset {
  id: MarketplaceId;
  name: string;
  shortLabel: string;
  badge: string;
  minLongestPx: number;
  zoomPx: number;
  idealWidthPx: number;
  idealHeightPx: number;
  minAspect: number;
  maxAspect: number;
  aspectLabel: string;
  pureWhiteRequired: boolean;
  minPureWhitePct: number;
  minFillPct: number;
  maxFillPct: number;
  targetFillPct: number;
  allowAlpha: boolean;
  maxFileBytes: number;
  recommendedFormat: 'image/jpeg' | 'image/webp' | 'image/png';
  preferredExt: 'jpg' | 'webp' | 'png';
  notes: string;
}

export const MARKETPLACE_RULESETS: MarketplaceRuleset[] = [
  {
    id: 'amazon-main',
    name: 'Amazon Main Listing',
    shortLabel: 'Amazon Main',
    badge: 'Pure White + 85% Fill',
    minLongestPx: 1000,
    zoomPx: 1600,
    idealWidthPx: 1600,
    idealHeightPx: 1600,
    minAspect: 0.85,
    maxAspect: 1.18,
    aspectLabel: '1:1 Square ideal',
    pureWhiteRequired: true,
    minPureWhitePct: 97,
    minFillPct: 85,
    maxFillPct: 96,
    targetFillPct: 88,
    allowAlpha: false,
    maxFileBytes: 10 * 1024 * 1024,
    recommendedFormat: 'image/jpeg',
    preferredExt: 'jpg',
    notes: 'Requires pure white (#FFFFFF) backdrop, product filling >= 85% of frame, 1600+ px for zoom, no transparency.',
  },
  {
    id: 'amazon-secondary',
    name: 'Amazon Secondary / Gallery',
    shortLabel: 'Amazon Gallery',
    badge: 'Zoom Ready',
    minLongestPx: 1000,
    zoomPx: 1600,
    idealWidthPx: 1600,
    idealHeightPx: 1600,
    minAspect: 0.65,
    maxAspect: 1.55,
    aspectLabel: '1:1 or 4:5',
    pureWhiteRequired: false,
    minPureWhitePct: 0,
    minFillPct: 50,
    maxFillPct: 98,
    targetFillPct: 85,
    allowAlpha: false,
    maxFileBytes: 10 * 1024 * 1024,
    recommendedFormat: 'image/jpeg',
    preferredExt: 'jpg',
    notes: 'Lifestyle or detail shot allowed — aim for 1600+ px longest edge so Amazon hover zoom activates cleanly.',
  },
  {
    id: 'etsy',
    name: 'Etsy Listing Photo',
    shortLabel: 'Etsy',
    badge: '4:3 / 2000px',
    minLongestPx: 1000,
    zoomPx: 2000,
    idealWidthPx: 2000,
    idealHeightPx: 1500,
    minAspect: 0.95,
    maxAspect: 1.55,
    aspectLabel: '4:3 or 1:1',
    pureWhiteRequired: false,
    minPureWhitePct: 0,
    minFillPct: 60,
    maxFillPct: 94,
    targetFillPct: 82,
    allowAlpha: false,
    maxFileBytes: 10 * 1024 * 1024,
    recommendedFormat: 'image/jpeg',
    preferredExt: 'jpg',
    notes: 'Etsy recommends 2000 px on the shortest/longest edge, 4:3 landscape or square framing, and crisp subject margins.',
  },
  {
    id: 'shopify',
    name: 'Shopify Storefront',
    shortLabel: 'Shopify',
    badge: '2048px WebP/JPG',
    minLongestPx: 800,
    zoomPx: 2048,
    idealWidthPx: 2048,
    idealHeightPx: 2048,
    minAspect: 0.75,
    maxAspect: 1.35,
    aspectLabel: '1:1 Square ideal',
    pureWhiteRequired: false,
    minPureWhitePct: 0,
    minFillPct: 65,
    maxFillPct: 95,
    targetFillPct: 85,
    allowAlpha: true,
    maxFileBytes: 20 * 1024 * 1024,
    recommendedFormat: 'image/webp',
    preferredExt: 'webp',
    notes: 'Square 2048 × 2048 px gives crisp storefront grids & zoom; WebP keeps store pages lightning fast.',
  },
  {
    id: 'ebay',
    name: 'eBay Main Photo',
    shortLabel: 'eBay',
    badge: '1600px + White',
    minLongestPx: 500,
    zoomPx: 1600,
    idealWidthPx: 1600,
    idealHeightPx: 1600,
    minAspect: 0.75,
    maxAspect: 1.35,
    aspectLabel: '1:1 Square ideal',
    pureWhiteRequired: true,
    minPureWhitePct: 95,
    minFillPct: 75,
    maxFillPct: 95,
    targetFillPct: 85,
    allowAlpha: false,
    maxFileBytes: 12 * 1024 * 1024,
    recommendedFormat: 'image/jpeg',
    preferredExt: 'jpg',
    notes: 'eBay requires >= 500 px (1600 px recommended for zoom) and favors clean white studio backdrops with clear framing.',
  },
  {
    id: 'walmart',
    name: 'Walmart Marketplace Main',
    shortLabel: 'Walmart',
    badge: 'Strict 1:1 White',
    minLongestPx: 1000,
    zoomPx: 2000,
    idealWidthPx: 2000,
    idealHeightPx: 2000,
    minAspect: 0.95,
    maxAspect: 1.05,
    aspectLabel: 'Strict 1:1 Square',
    pureWhiteRequired: true,
    minPureWhitePct: 97,
    minFillPct: 80,
    maxFillPct: 95,
    targetFillPct: 86,
    allowAlpha: false,
    maxFileBytes: 5 * 1024 * 1024,
    recommendedFormat: 'image/jpeg',
    preferredExt: 'jpg',
    notes: 'Strict 1:1 square, pure white (#FFFFFF) background, 2000 × 2000 px zoom-ready JPEG under 5 MB.',
  },
  {
    id: 'google-merchant',
    name: 'Google Merchant Center',
    shortLabel: 'Google Shopping',
    badge: 'Clean White 85%',
    minLongestPx: 800,
    zoomPx: 1200,
    idealWidthPx: 1200,
    idealHeightPx: 1200,
    minAspect: 0.75,
    maxAspect: 1.35,
    aspectLabel: '1:1 Square ideal',
    pureWhiteRequired: true,
    minPureWhitePct: 95,
    minFillPct: 75,
    maxFillPct: 94,
    targetFillPct: 85,
    allowAlpha: false,
    maxFileBytes: 16 * 1024 * 1024,
    recommendedFormat: 'image/jpeg',
    preferredExt: 'jpg',
    notes: 'Clean white backdrop, product filling 75–90% of frame with no borders, watermarks, or edge cropping.',
  },
  {
    id: 'poshmark-mercari',
    name: 'Poshmark / Mercari',
    shortLabel: 'Poshmark / Mercari',
    badge: '1:1 Square',
    minLongestPx: 1000,
    zoomPx: 1080,
    idealWidthPx: 1080,
    idealHeightPx: 1080,
    minAspect: 0.95,
    maxAspect: 1.05,
    aspectLabel: 'Strict 1:1 Square',
    pureWhiteRequired: false,
    minPureWhitePct: 0,
    minFillPct: 65,
    maxFillPct: 95,
    targetFillPct: 84,
    allowAlpha: false,
    maxFileBytes: 10 * 1024 * 1024,
    recommendedFormat: 'image/jpeg',
    preferredExt: 'jpg',
    notes: 'Square 1:1 cover photos (1080 × 1080 px) keep items centered without awkward feed cropping.',
  },
];

export function getRulesetById(id: MarketplaceId): MarketplaceRuleset {
  return MARKETPLACE_RULESETS.find((r) => r.id === id) ?? MARKETPLACE_RULESETS[0];
}

export type CheckStatus = 'pass' | 'warn' | 'fail';
export type EdgeSide = 'top' | 'right' | 'bottom' | 'left';

export interface AuditCheckItem {
  id: 'resolution' | 'aspect' | 'white-bg' | 'fill' | 'clipping' | 'alpha' | 'filesize';
  label: string;
  status: CheckStatus;
  actual: string;
  expected: string;
  detail: string;
}

export interface SubjectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MarketplaceAuditResult {
  rulesetId: MarketplaceId;
  score: number;
  passedAll: boolean;
  failCount: number;
  warnCount: number;
  checks: AuditCheckItem[];
  pureWhitePct: number;
  worstBgRgb: [number, number, number];
  avgBgRgb: [number, number, number];
  transparentPixels: number;
  subjectBox: SubjectBox | null;
  fillPct: number;
  widthFillPct: number;
  heightFillPct: number;
  clippedEdges: EdgeSide[];
  defectHeatmap: RawBitmap;
}

function isNearWhiteExteriorCandidate(r: number, g: number, b: number, a: number, minChannel = 198, maxChroma = 42): boolean {
  if (a < 250) return true;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  return minC >= minChannel && maxC - minC <= maxChroma;
}

function isPureWhitePixel(r: number, g: number, b: number, a: number): boolean {
  return a >= 250 && r >= 250 && g >= 250 && b >= 250;
}

/**
 * Border-seeded BFS flooding exterior background pixels + subject bounding box + defect heatmap.
 */
export function analyzeExteriorAndSubject(
  bitmap: RawBitmap,
  options?: { minChannel?: number; maxChroma?: number }
): {
  bgMask: Uint8Array;
  bgCount: number;
  pureWhitePct: number;
  worstBgRgb: [number, number, number];
  avgBgRgb: [number, number, number];
  subjectBox: SubjectBox | null;
  clippedEdges: EdgeSide[];
  defectHeatmap: RawBitmap;
} {
  const { width: w, height: h, data } = bitmap;
  const total = w * h;
  const minChannel = options?.minChannel ?? 198;
  const maxChroma = options?.maxChroma ?? 42;

  const bgMask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const trySeed = (x: number, y: number) => {
    const idx = y * w + x;
    if (bgMask[idx]) return;
    const p = idx * 4;
    if (isNearWhiteExteriorCandidate(data[p], data[p + 1], data[p + 2], data[p + 3], minChannel, maxChroma)) {
      bgMask[idx] = 1;
      queue[qTail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % w;
    const cy = (cur - cx) / w;

    // 4-connected flood fill
    if (cx > 0) trySeed(cx - 1, cy);
    if (cx < w - 1) trySeed(cx + 1, cy);
    if (cy > 0) trySeed(cx, cy - 1);
    if (cy < h - 1) trySeed(cx, cy + 1);
  }

  let bgCount = 0;
  let pureWhiteCount = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let worstLuma = 256;
  let worstBgRgb: [number, number, number] = [255, 255, 255];

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  // Perimeter counts as background check even when the backdrop is dark/colored
  let perimeterTotal = 0;
  let perimeterPureWhite = 0;

  const heatmap = new Uint8ClampedArray(total * 4);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const a = data[p + 3];
      const onBorder = x === 0 || x === w - 1 || y === 0 || y === h - 1;

      if (onBorder) {
        perimeterTotal++;
        if (isPureWhitePixel(r, g, b, a)) perimeterPureWhite++;
      }

      if (bgMask[idx] === 1) {
        bgCount++;
        sumR += r;
        sumG += g;
        sumB += b;
        const pure = isPureWhitePixel(r, g, b, a);
        if (pure) {
          pureWhiteCount++;
          // Clean pure-white exterior shown as soft mint-white on heatmap
          heatmap[p] = 240;
          heatmap[p + 1] = 253;
          heatmap[p + 2] = 244;
          heatmap[p + 3] = 255;
        } else {
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          if (luma < worstLuma) {
            worstLuma = luma;
            worstBgRgb = [r, g, b];
          }
          // Vivid coral/amber defect highlight scaled by distance from pure white
          const dist = Math.min(1, (255 - Math.min(r, g, b)) / 40);
          heatmap[p] = 255;
          heatmap[p + 1] = Math.round(170 - dist * 120);
          heatmap[p + 2] = Math.round(90 - dist * 40);
          heatmap[p + 3] = 255;
        }
      } else {
        if (a >= 25) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }

        if (onBorder && !isPureWhitePixel(r, g, b, a)) {
          // Dark/colored border pixels also glow red on heatmap
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          if (bgCount === 0 && luma < worstLuma) {
            worstLuma = luma;
            worstBgRgb = [r, g, b];
          }
          heatmap[p] = 255;
          heatmap[p + 1] = 84;
          heatmap[p + 2] = 112;
          heatmap[p + 3] = 255;
        } else {
          // Subtle ghosted grayscale silhouette of the product itself
          const gray = Math.round((0.299 * r + 0.587 * g + 0.114 * b) * 0.65 + 45);
          heatmap[p] = gray;
          heatmap[p + 1] = gray;
          heatmap[p + 2] = Math.min(255, gray + 10);
          heatmap[p + 3] = 255;
        }
      }
    }
  }

  let pureWhitePct = 0;
  let avgBgRgb: [number, number, number] = [255, 255, 255];

  if (bgCount > 0) {
    // Factor in non-white perimeter coverage so dark studio backgrounds can't cheat by having 1 white corner
    const borderRatio = perimeterTotal > 0 ? perimeterPureWhite / perimeterTotal : 1;
    const bfsRatio = pureWhiteCount / bgCount;
    // If exterior BFS reached most of the border, use bfsRatio; if border is mostly dark/colored, penalize fairly
    const effectiveRatio = bgCount < total * 0.03 ? Math.min(bfsRatio, borderRatio) : bfsRatio;
    pureWhitePct = +(effectiveRatio * 100).toFixed(1);
    avgBgRgb = [
      Math.round(sumR / bgCount),
      Math.round(sumG / bgCount),
      Math.round(sumB / bgCount),
    ];
  } else {
    pureWhitePct = perimeterTotal > 0 ? +((perimeterPureWhite / perimeterTotal) * 100).toFixed(1) : 0;
    avgBgRgb = worstBgRgb;
  }

  const subjectBox: SubjectBox | null =
    maxX >= minX && maxY >= minY
      ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
      : null;

  const clippedEdges: EdgeSide[] = [];
  if (subjectBox) {
    if (subjectBox.y <= 0) clippedEdges.push('top');
    if (subjectBox.x + subjectBox.width >= w) clippedEdges.push('right');
    if (subjectBox.y + subjectBox.height >= h) clippedEdges.push('bottom');
    if (subjectBox.x <= 0) clippedEdges.push('left');
  }

  return {
    bgMask,
    bgCount,
    pureWhitePct,
    worstBgRgb,
    avgBgRgb,
    subjectBox,
    clippedEdges,
    defectHeatmap: { width: w, height: h, data: heatmap },
  };
}

/**
 * Runs a full deterministic marketplace compliance audit on a bitmap.
 */
export function auditMarketplaceImage(
  bitmap: RawBitmap,
  ruleset: MarketplaceRuleset,
  meta?: { fileSizeBytes?: number; mimeType?: string }
): MarketplaceAuditResult {
  const { width: origW, height: origH, data } = bitmap;

  // Full-resolution alpha transparency scan
  let transparentPixels = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 250) transparentPixels++;
  }

  // Run BFS & heatmap at full res up to 640px; downscale above 640px for instant <10ms mobile feedback
  const maxAuditDim = 640;
  const maxSide = Math.max(origW, origH);
  const workBmp =
    maxSide > maxAuditDim
      ? resampleBitmap(
          bitmap,
          Math.max(1, Math.round((origW * maxAuditDim) / maxSide)),
          Math.max(1, Math.round((origH * maxAuditDim) / maxSide)),
          'bilinear'
        )
      : bitmap;

  const analysis = analyzeExteriorAndSubject(workBmp);
  const scaleBackX = origW / workBmp.width;
  const scaleBackY = origH / workBmp.height;

  const subjectBox: SubjectBox | null = analysis.subjectBox
    ? {
        x: Math.round(analysis.subjectBox.x * scaleBackX),
        y: Math.round(analysis.subjectBox.y * scaleBackY),
        width: Math.min(origW, Math.max(1, Math.round(analysis.subjectBox.width * scaleBackX))),
        height: Math.min(origH, Math.max(1, Math.round(analysis.subjectBox.height * scaleBackY))),
      }
    : null;

  const widthFillPct = subjectBox ? +((subjectBox.width / origW) * 100).toFixed(1) : 0;
  const heightFillPct = subjectBox ? +((subjectBox.height / origH) * 100).toFixed(1) : 0;
  const fillPct = +Math.max(widthFillPct, heightFillPct).toFixed(1);

  const checks: AuditCheckItem[] = [];

  // 1. Resolution & Zoom Eligibility
  const longest = Math.max(origW, origH);
  if (longest >= ruleset.zoomPx) {
    checks.push({
      id: 'resolution',
      label: 'Resolution & Zoom',
      status: 'pass',
      actual: `${origW} × ${origH} px`,
      expected: `>= ${ruleset.zoomPx} px zoom-ready`,
      detail: 'Crisp high-res photo — buyer hover zoom will activate smoothly.',
    });
  } else if (longest >= ruleset.minLongestPx) {
    checks.push({
      id: 'resolution',
      label: 'Resolution & Zoom',
      status: 'warn',
      actual: `${origW} × ${origH} px`,
      expected: `>= ${ruleset.zoomPx} px for zoom`,
      detail: `Meets ${ruleset.minLongestPx} px minimum, but ${ruleset.zoomPx}+ px is recommended for crisp zoom.`,
    });
  } else {
    checks.push({
      id: 'resolution',
      label: 'Resolution & Zoom',
      status: 'fail',
      actual: `${origW} × ${origH} px`,
      expected: `>= ${ruleset.minLongestPx} px (${ruleset.zoomPx} px ideal)`,
      detail: 'Too small for this marketplace — zoom will stay disabled or listing may be rejected.',
    });
  }

  // 2. Aspect Ratio
  const aspect = origW / origH;
  const aspectOk = aspect >= ruleset.minAspect && aspect <= ruleset.maxAspect;
  checks.push({
    id: 'aspect',
    label: 'Frame Shape (Aspect Ratio)',
    status: aspectOk ? 'pass' : 'fail',
    actual: `${aspect.toFixed(2)}:1`,
    expected: ruleset.aspectLabel,
    detail: aspectOk
      ? 'Matches this marketplace’s framing shape with no awkward cropping.'
      : `Photo is ${aspect.toFixed(2)}:1; reframe to ${ruleset.aspectLabel} for clean catalog cards.`,
  });

  // 3. Pure-White #FFFFFF Background Audit
  const worstHex = rgbToHex(analysis.worstBgRgb);
  if (ruleset.pureWhiteRequired) {
    if (analysis.pureWhitePct >= ruleset.minPureWhitePct) {
      checks.push({
        id: 'white-bg',
        label: 'Pure-White Background (#FFFFFF)',
        status: 'pass',
        actual: `${analysis.pureWhitePct}% pure white`,
        expected: `>= ${ruleset.minPureWhitePct}% #FFFFFF`,
        detail: 'Exterior background is clean pure white — ready for automated marketplace bots.',
      });
    } else {
      checks.push({
        id: 'white-bg',
        label: 'Pure-White Background (#FFFFFF)',
        status: 'fail',
        actual: `${analysis.pureWhitePct}% (worst ${worstHex})`,
        expected: `>= ${ruleset.minPureWhitePct}% #FFFFFF`,
        detail: `Off-white backdrop or corner shadows detected (${worstHex}). Check the Defect Heatmap or click Fix All!`,
      });
    }
  } else {
    checks.push({
      id: 'white-bg',
      label: 'Background Cleanliness',
      status: 'pass',
      actual: `${analysis.pureWhitePct}% pure white`,
      expected: 'White optional here',
      detail: 'Pure white is optional for this slot, though clean bright backdrops still help products pop.',
    });
  }

  // 4. Subject Fill Ratio (e.g. Amazon >= 85% rule)
  if (!subjectBox) {
    checks.push({
      id: 'fill',
      label: 'Product Fill Ratio',
      status: 'fail',
      actual: '0% (empty)',
      expected: `${ruleset.minFillPct}%–${ruleset.maxFillPct}%`,
      detail: 'Could not detect a visible product against the background.',
    });
  } else if (fillPct >= ruleset.minFillPct && fillPct <= ruleset.maxFillPct) {
    checks.push({
      id: 'fill',
      label: 'Product Fill Ratio',
      status: 'pass',
      actual: `${fillPct}% of frame`,
      expected: `${ruleset.minFillPct}%–${ruleset.maxFillPct}%`,
      detail: 'Great framing — your product fills the frame nicely with balanced breathing room.',
    });
  } else if (fillPct < ruleset.minFillPct) {
    checks.push({
      id: 'fill',
      label: 'Product Fill Ratio',
      status: 'fail',
      actual: `${fillPct}% of frame`,
      expected: `>= ${ruleset.minFillPct}%`,
      detail: `Product looks too small in the frame (${fillPct}% vs ${ruleset.minFillPct}% rule). Auto-Fix will zoom & center it!`,
    });
  } else {
    checks.push({
      id: 'fill',
      label: 'Product Fill Ratio',
      status: 'warn',
      actual: `${fillPct}% of frame`,
      expected: `<= ${ruleset.maxFillPct}%`,
      detail: 'Product is packed very tightly against the frame edges — add a tiny margin for safety.',
    });
  }

  // 5. Edge-Clipping Alert
  if (analysis.clippedEdges.length === 0) {
    checks.push({
      id: 'clipping',
      label: 'Edge Clipping Check',
      status: 'pass',
      actual: 'Clean margins',
      expected: 'No cropped edges',
      detail: 'No part of your product is cut off or touching the outer border.',
    });
  } else {
    checks.push({
      id: 'clipping',
      label: 'Edge Clipping Check',
      status: 'fail',
      actual: `Touching ${analysis.clippedEdges.join(', ')}`,
      expected: 'Clear margin on all 4 sides',
      detail: `Subject touches the ${analysis.clippedEdges.join(' & ')} edge(s), which looks cropped in search grids.`,
    });
  }

  // 6. Alpha Transparency
  if (ruleset.allowAlpha || transparentPixels === 0) {
    checks.push({
      id: 'alpha',
      label: 'No Transparency (Solid Backdrop)',
      status: 'pass',
      actual: transparentPixels === 0 ? '100% opaque' : `${transparentPixels} clear px (allowed)`,
      expected: ruleset.allowAlpha ? 'Allowed' : 'Solid sRGB',
      detail: transparentPixels === 0
        ? 'Solid opaque image — won’t turn black when converted by marketplace uploaders.'
        : 'Transparency is allowed on this platform.',
    });
  } else {
    checks.push({
      id: 'alpha',
      label: 'No Transparency (Solid Backdrop)',
      status: 'fail',
      actual: `${transparentPixels.toLocaleString()} transparent px`,
      expected: '0 transparent px',
      detail: 'Transparent pixels can turn pitch black on JPEG marketplaces. Auto-Fix flattens onto #FFFFFF.',
    });
  }

  // 7. File Size & Format
  if (meta?.fileSizeBytes !== undefined) {
    const sizeOk = meta.fileSizeBytes <= ruleset.maxFileBytes;
    const mb = (meta.fileSizeBytes / (1024 * 1024)).toFixed(2);
    const maxMb = (ruleset.maxFileBytes / (1024 * 1024)).toFixed(0);
    checks.push({
      id: 'filesize',
      label: 'File Size Limit',
      status: sizeOk ? 'pass' : 'fail',
      actual: `${mb} MB`,
      expected: `<= ${maxMb} MB`,
      detail: sizeOk
        ? 'Well within the marketplace upload file size limit.'
        : `File exceeds the ${maxMb} MB cap — export as optimized ${ruleset.preferredExt.toUpperCase()}.`,
    });
  }

  const failCount = checks.filter((c) => c.status === 'fail').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;
  const passCount = checks.filter((c) => c.status === 'pass').length;
  const score = Math.round(((passCount + warnCount * 0.5) / Math.max(1, checks.length)) * 100);

  return {
    rulesetId: ruleset.id,
    score,
    passedAll: failCount === 0 && warnCount === 0,
    failCount,
    warnCount,
    checks,
    pureWhitePct: analysis.pureWhitePct,
    worstBgRgb: analysis.worstBgRgb,
    avgBgRgb: analysis.avgBgRgb,
    transparentPixels,
    subjectBox,
    fillPct,
    widthFillPct,
    heightFillPct,
    clippedEdges: analysis.clippedEdges,
    defectHeatmap: analysis.defectHeatmap,
  };
}

export interface AutoFixOptions {
  targetFillPct?: number;
  snapWhite?: boolean;
  reframe?: boolean;
  whiteTolerance?: number; // 0..100, default 60 -> controls minChannel for exterior near-white snap
  outputWidthPx?: number;
  outputHeightPx?: number;
}

export interface AutoFixResult {
  bitmap: RawBitmap;
  outputWidth: number;
  outputHeight: number;
  appliedSteps: string[];
}

/**
 * 1-Click Auto-Fixer:
 * 1. Flattens any transparency onto pure #FFFFFF
 * 2. Smoothly snaps near-white exterior background pixels to exact #FFFFFF with feathered 1px edge blend
 * 3. Crops tight around the product and reframes it dead-center at `targetFillPct` on a compliant
 *    #FFFFFF canvas using high-precision Lanczos-3 resampling.
 */
export function autoFixMarketplaceBitmap(
  src: RawBitmap,
  ruleset: MarketplaceRuleset,
  options?: AutoFixOptions
): AutoFixResult {
  const snapWhite = options?.snapWhite ?? true;
  const reframe = options?.reframe ?? true;
  const targetFillPct = Math.max(55, Math.min(94, options?.targetFillPct ?? ruleset.targetFillPct));
  const whiteTolerance = Math.max(10, Math.min(100, options?.whiteTolerance ?? 60));
  const minChannel = Math.round(235 - whiteTolerance * 0.8); // tol=60 => 187
  const maxChroma = Math.round(24 + whiteTolerance * 0.45); // tol=60 => 51

  const appliedSteps: string[] = [];

  // Step 1: Flatten alpha onto #FFFFFF
  const flatData = new Uint8ClampedArray(src.data.length);
  let hadAlpha = false;
  for (let i = 0; i < src.data.length; i += 4) {
    const a = src.data[i + 3];
    if (a < 255) {
      hadAlpha = true;
      const af = a / 255;
      flatData[i] = Math.round(src.data[i] * af + 255 * (1 - af));
      flatData[i + 1] = Math.round(src.data[i + 1] * af + 255 * (1 - af));
      flatData[i + 2] = Math.round(src.data[i + 2] * af + 255 * (1 - af));
      flatData[i + 3] = 255;
    } else {
      flatData[i] = src.data[i];
      flatData[i + 1] = src.data[i + 1];
      flatData[i + 2] = src.data[i + 2];
      flatData[i + 3] = 255;
    }
  }
  if (hadAlpha) {
    appliedSteps.push('Flattened transparency onto #FFFFFF');
  }

  let working: RawBitmap = { width: src.width, height: src.height, data: flatData };

  // Step 2: Border-seeded soft near-white exterior snap to #FFFFFF
  const analysis = analyzeExteriorAndSubject(working, { minChannel, maxChroma });
  if (snapWhite && analysis.bgCount > 0) {
    const { width: w, height: h, data } = working;
    const cleaned = new Uint8ClampedArray(data);
    const { bgMask } = analysis;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const p = idx * 4;
        if (bgMask[idx] === 1) {
          cleaned[p] = 255;
          cleaned[p + 1] = 255;
          cleaned[p + 2] = 255;
          cleaned[p + 3] = 255;
        } else {
          // Soft 1-pixel anti-alias edge polish for bright fringe pixels touching exterior background
          const touchesBg =
            (x > 0 && bgMask[idx - 1] === 1) ||
            (x < w - 1 && bgMask[idx + 1] === 1) ||
            (y > 0 && bgMask[idx - w] === 1) ||
            (y < h - 1 && bgMask[idx + w] === 1);
          if (touchesBg) {
            const minC = Math.min(data[p], data[p + 1], data[p + 2]);
            if (minC >= minChannel - 20) {
              const blend = Math.min(1, (minC - (minChannel - 20)) / 45) * 0.65;
              cleaned[p] = Math.round(data[p] + (255 - data[p]) * blend);
              cleaned[p + 1] = Math.round(data[p + 1] + (255 - data[p + 1]) * blend);
              cleaned[p + 2] = Math.round(data[p + 2] + (255 - data[p + 2]) * blend);
            }
          }
        }
      }
    }
    working = { width: w, height: h, data: cleaned };
    appliedSteps.push('Snapped near-white backdrop to pure #FFFFFF');
  }

  // Step 3: Auto-center & reframe to compliant dimensions & target fill % using Lanczos-3
  const outW = Math.max(64, Math.round(options?.outputWidthPx ?? ruleset.idealWidthPx));
  const outH = Math.max(64, Math.round(options?.outputHeightPx ?? ruleset.idealHeightPx));

  if (!reframe || !analysis.subjectBox) {
    if (working.width !== outW || working.height !== outH) {
      const resized = resampleBitmap(working, outW, outH, 'lanczos3');
      appliedSteps.push(`Resized to ${outW} × ${outH} px (Lanczos-3)`);
      return { bitmap: resized, outputWidth: outW, outputHeight: outH, appliedSteps };
    }
    return { bitmap: working, outputWidth: working.width, outputHeight: working.height, appliedSteps };
  }

  const box = analysis.subjectBox;
  // Crop tight subject box from cleaned working bitmap
  const cropData = new Uint8ClampedArray(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const srcStart = ((box.y + y) * working.width + box.x) * 4;
    const dstStart = y * box.width * 4;
    cropData.set(working.data.subarray(srcStart, srcStart + box.width * 4), dstStart);
  }
  const subjectBmp: RawBitmap = { width: box.width, height: box.height, data: cropData };

  // Compute exact scaled size so max(scaledW/outW, scaledH/outH) === targetFillPct / 100
  const maxBoxW = Math.max(1, Math.round(outW * (targetFillPct / 100)));
  const maxBoxH = Math.max(1, Math.round(outH * (targetFillPct / 100)));
  const scale = Math.min(maxBoxW / subjectBmp.width, maxBoxH / subjectBmp.height);
  const scaledW = Math.max(1, Math.min(outW - 4, Math.round(subjectBmp.width * scale)));
  const scaledH = Math.max(1, Math.min(outH - 4, Math.round(subjectBmp.height * scale)));

  const resampledSubject = resampleBitmap(subjectBmp, scaledW, scaledH, 'lanczos3');

  // Composite dead-center onto pure #FFFFFF canvas
  const canvasData = new Uint8ClampedArray(outW * outH * 4);
  canvasData.fill(255);

  const offsetX = Math.floor((outW - scaledW) / 2);
  const offsetY = Math.floor((outH - scaledH) / 2);

  for (let y = 0; y < scaledH; y++) {
    const srcRow = y * scaledW * 4;
    const dstRow = ((offsetY + y) * outW + offsetX) * 4;
    canvasData.set(resampledSubject.data.subarray(srcRow, srcRow + scaledW * 4), dstRow);
  }

  appliedSteps.push(`Auto-centered product at ${targetFillPct}% fill on ${outW} × ${outH} px #FFFFFF canvas`);

  return {
    bitmap: { width: outW, height: outH, data: canvasData },
    outputWidth: outW,
    outputHeight: outH,
    appliedSteps,
  };
}

export function rgbToHex([r, g, b]: [number, number, number]): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
  return `#${h(r)}${h(g)}${h(b)}`;
}
