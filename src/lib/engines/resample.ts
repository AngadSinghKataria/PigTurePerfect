export interface RawBitmap {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type ResampleAlgorithm =
  | 'lanczos3'
  | 'bicubic'
  | 'bilinear'
  | 'progressive'
  | 'nearest'
  | 'edge-upscale';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function sinc(x: number): number {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

export function lanczosKernel(x: number, a = 3): number {
  const ax = Math.abs(x);
  if (ax >= a) return 0;
  return sinc(ax) * sinc(ax / a);
}

export function bicubicKernel(x: number): number {
  const ax = Math.abs(x);
  if (ax <= 1) return 1.5 * ax * ax * ax - 2.5 * ax * ax + 1;
  if (ax < 2) return -0.5 * ax * ax * ax + 2.5 * ax * ax - 4 * ax + 2;
  return 0;
}

function separableResample(
  src: RawBitmap,
  dstW: number,
  dstH: number,
  kernel: (x: number) => number,
  radius: number
): RawBitmap {
  const srcW = src.width;
  const srcH = src.height;
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  const filterScaleX = Math.max(1, scaleX);
  const filterScaleY = Math.max(1, scaleY);
  const supportX = radius * filterScaleX;
  const supportY = radius * filterScaleY;

  // Horizontal pass -> Float32Array [dstW * srcH * 4]
  const temp = new Float32Array(dstW * srcH * 4);
  for (let x = 0; x < dstW; x++) {
    const center = (x + 0.5) * scaleX - 0.5;
    const left = Math.max(0, Math.floor(center - supportX));
    const right = Math.min(srcW - 1, Math.ceil(center + supportX));
    const weights: number[] = [];
    let wSum = 0;
    for (let sx = left; sx <= right; sx++) {
      const w = kernel((sx - center) / filterScaleX);
      weights.push(w);
      wSum += w;
    }
    const invSum = wSum !== 0 ? 1 / wSum : 1;

    for (let y = 0; y < srcH; y++) {
      let r = 0, g = 0, b = 0, a = 0;
      const rowOffset = y * srcW * 4;
      for (let i = 0, sx = left; sx <= right; sx++, i++) {
        const w = weights[i] * invSum;
        const idx = rowOffset + sx * 4;
        r += src.data[idx] * w;
        g += src.data[idx + 1] * w;
        b += src.data[idx + 2] * w;
        a += src.data[idx + 3] * w;
      }
      const dIdx = (y * dstW + x) * 4;
      temp[dIdx] = r;
      temp[dIdx + 1] = g;
      temp[dIdx + 2] = b;
      temp[dIdx + 3] = a;
    }
  }

  // Vertical pass -> Uint8ClampedArray [dstW * dstH * 4]
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const center = (y + 0.5) * scaleY - 0.5;
    const top = Math.max(0, Math.floor(center - supportY));
    const bottom = Math.min(srcH - 1, Math.ceil(center + supportY));
    const weights: number[] = [];
    let wSum = 0;
    for (let sy = top; sy <= bottom; sy++) {
      const w = kernel((sy - center) / filterScaleY);
      weights.push(w);
      wSum += w;
    }
    const invSum = wSum !== 0 ? 1 / wSum : 1;

    for (let x = 0; x < dstW; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let i = 0, sy = top; sy <= bottom; sy++, i++) {
        const w = weights[i] * invSum;
        const tIdx = (sy * dstW + x) * 4;
        r += temp[tIdx] * w;
        g += temp[tIdx + 1] * w;
        b += temp[tIdx + 2] * w;
        a += temp[tIdx + 3] * w;
      }
      const oIdx = (y * dstW + x) * 4;
      out[oIdx] = clampByte(r);
      out[oIdx + 1] = clampByte(g);
      out[oIdx + 2] = clampByte(b);
      out[oIdx + 3] = clampByte(a);
    }
  }

  return { width: dstW, height: dstH, data: out };
}

export function resampleNearest(src: RawBitmap, dstW: number, dstH: number): RawBitmap {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / dstH));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / dstW));
      const sIdx = (sy * src.width + sx) * 4;
      const dIdx = (y * dstW + x) * 4;
      out[dIdx] = src.data[sIdx];
      out[dIdx + 1] = src.data[sIdx + 1];
      out[dIdx + 2] = src.data[sIdx + 2];
      out[dIdx + 3] = src.data[sIdx + 3];
    }
  }
  return { width: dstW, height: dstH, data: out };
}

export function resampleBilinear(src: RawBitmap, dstW: number, dstH: number): RawBitmap {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const scaleX = src.width / dstW;
  const scaleY = src.height / dstH;
  for (let y = 0; y < dstH; y++) {
    const sy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(sy)));
    const y1 = Math.min(src.height - 1, y0 + 1);
    const fy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < dstW; x++) {
      const sx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(sx)));
      const x1 = Math.min(src.width - 1, x0 + 1);
      const fx = Math.max(0, Math.min(1, sx - x0));

      const i00 = (y0 * src.width + x0) * 4;
      const i10 = (y0 * src.width + x1) * 4;
      const i01 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;
      const dIdx = (y * dstW + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src.data[i00 + c] * (1 - fx) + src.data[i10 + c] * fx;
        const bot = src.data[i01 + c] * (1 - fx) + src.data[i11 + c] * fx;
        out[dIdx + c] = clampByte(top * (1 - fy) + bot * fy);
      }
    }
  }
  return { width: dstW, height: dstH, data: out };
}

export function applyUnsharpMask(src: RawBitmap, amount = 0.65, threshold = 4): RawBitmap {
  const { width, height, data } = src;
  const blurred = new Uint8ClampedArray(data.length);
  // 3x3 Gaussian blur [1 2 1; 2 4 2; 1 2 1] / 16
  for (let y = 0; y < height; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const dIdx = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const sum =
          data[(ym * width + xm) * 4 + c] +
          2 * data[(ym * width + x) * 4 + c] +
          data[(ym * width + xp) * 4 + c] +
          2 * data[(y * width + xm) * 4 + c] +
          4 * data[dIdx + c] +
          2 * data[(y * width + xp) * 4 + c] +
          data[(yp * width + xm) * 4 + c] +
          2 * data[(yp * width + x) * 4 + c] +
          data[(yp * width + xp) * 4 + c];
        blurred[dIdx + c] = sum >> 4;
      }
      blurred[dIdx + 3] = data[dIdx + 3];
    }
  }

  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = data[i + c] - blurred[i + c];
      if (Math.abs(diff) >= threshold) {
        out[i + c] = clampByte(data[i + c] + diff * amount);
      } else {
        out[i + c] = data[i + c];
      }
    }
    out[i + 3] = data[i + 3];
  }
  return { width, height, data: out };
}

export function resampleBitmap(
  src: RawBitmap,
  targetW: number,
  targetH: number,
  algorithm: ResampleAlgorithm = 'lanczos3',
  sharpenAmount = 0.65
): RawBitmap {
  const dstW = Math.max(1, Math.round(targetW));
  const dstH = Math.max(1, Math.round(targetH));
  if (dstW === src.width && dstH === src.height && algorithm !== 'edge-upscale') {
    return { width: dstW, height: dstH, data: new Uint8ClampedArray(src.data) };
  }

  switch (algorithm) {
    case 'nearest':
      return resampleNearest(src, dstW, dstH);
    case 'bilinear':
      return resampleBilinear(src, dstW, dstH);
    case 'bicubic':
      return separableResample(src, dstW, dstH, bicubicKernel, 2);
    case 'lanczos3':
      return separableResample(src, dstW, dstH, (x) => lanczosKernel(x, 3), 3);
    case 'progressive': {
      // Multi-step halving for ultra-crisp thumbnail downscaling without aliasing
      let cur: RawBitmap = src;
      while (cur.width * 0.5 > dstW * 1.15 || cur.height * 0.5 > dstH * 1.15) {
        const nextW = cur.width * 0.5 > dstW * 1.15 ? Math.max(dstW, Math.round(cur.width * 0.5)) : cur.width;
        const nextH = cur.height * 0.5 > dstH * 1.15 ? Math.max(dstH, Math.round(cur.height * 0.5)) : cur.height;
        cur = separableResample(cur, nextW, nextH, bicubicKernel, 2);
      }
      const finalImg = separableResample(cur, dstW, dstH, (x) => lanczosKernel(x, 3), 3);
      return applyUnsharpMask(finalImg, 0.25, 3);
    }
    case 'edge-upscale': {
      const base = separableResample(src, dstW, dstH, (x) => lanczosKernel(x, 3), 3);
      return applyUnsharpMask(base, sharpenAmount, 4);
    }
  }
}

export function physicalToPixels(value: number, unit: 'px' | '%' | 'cm' | 'in', origPx: number, dpi = 300): number {
  switch (unit) {
    case 'px':
      return Math.max(1, Math.round(value));
    case '%':
      return Math.max(1, Math.round((origPx * value) / 100));
    case 'in':
      return Math.max(1, Math.round(value * dpi));
    case 'cm':
      return Math.max(1, Math.round((value / 2.54) * dpi));
  }
}
