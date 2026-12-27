import type { RawBitmap } from './resample';

export interface Point2D {
  x: number;
  y: number;
}

export type Matrix3x3 = [
  number, number, number,
  number, number, number,
  number, number, number
];

/**
 * Solves for the 3x3 projective homography H such that H * src[i] ~ dst[i]
 * using Direct Linear Transform (DLT) + Gaussian elimination with partial pivoting.
 */
export function solveHomography(src: [Point2D, Point2D, Point2D, Point2D], dst: [Point2D, Point2D, Point2D, Point2D]): Matrix3x3 {
  // 8x9 augmented matrix for A * h = b where h8 = 1
  const M: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;
    M.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy, dx]);
    M.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy, dy]);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivot = row;
      }
    }
    if (maxVal < 1e-12) {
      return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    }
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }

    const div = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= div;
    }
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return [
    M[0][8], M[1][8], M[2][8],
    M[3][8], M[4][8], M[5][8],
    M[6][8], M[7][8], 1,
  ];
}

export function applyHomography(H: Matrix3x3, p: Point2D): Point2D {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  if (Math.abs(w) < 1e-12) return { x: 0, y: 0 };
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / w,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / w,
  };
}

function cubicWeight(t: number): [number, number, number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    -0.5 * t3 + t2 - 0.5 * t,
    1.5 * t3 - 2.5 * t2 + 1,
    -1.5 * t3 + 2 * t2 + 0.5 * t,
    0.5 * t3 - 0.5 * t2,
  ];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function sampleBilinear(src: RawBitmap, x: number, y: number, out: Uint8ClampedArray, dstIdx: number): void {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const cx0 = clamp(x0, 0, src.width - 1);
  const cx1 = clamp(x0 + 1, 0, src.width - 1);
  const cy0 = clamp(y0, 0, src.height - 1);
  const cy1 = clamp(y0 + 1, 0, src.height - 1);

  const i00 = (cy0 * src.width + cx0) * 4;
  const i10 = (cy0 * src.width + cx1) * 4;
  const i01 = (cy1 * src.width + cx0) * 4;
  const i11 = (cy1 * src.width + cx1) * 4;
  const d = src.data;

  for (let c = 0; c < 4; c++) {
    const top = d[i00 + c] * (1 - fx) + d[i10 + c] * fx;
    const bot = d[i01 + c] * (1 - fx) + d[i11 + c] * fx;
    out[dstIdx + c] = Math.round(top * (1 - fy) + bot * fy);
  }
}

function sampleBicubic(src: RawBitmap, x: number, y: number, out: Uint8ClampedArray, dstIdx: number): void {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const wx = cubicWeight(x - x0);
  const wy = cubicWeight(y - y0);
  const d = src.data;

  for (let c = 0; c < 4; c++) {
    let val = 0;
    for (let j = -1; j <= 2; j++) {
      const sy = clamp(y0 + j, 0, src.height - 1);
      const wyj = wy[j + 1];
      let rowVal = 0;
      for (let i = -1; i <= 2; i++) {
        const sx = clamp(x0 + i, 0, src.width - 1);
        rowVal += d[(sy * src.width + sx) * 4 + c] * wx[i + 1];
      }
      val += rowVal * wyj;
    }
    out[dstIdx + c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
  }
}

/**
 * Warps `src` into an output bitmap of size (outWidth x outHeight).
 * Provide `dstToSrc` homography mapping destination pixel -> source pixel.
 */
export function warpPerspective(
  src: RawBitmap,
  srcQuad: [Point2D, Point2D, Point2D, Point2D],
  dstQuad: [Point2D, Point2D, Point2D, Point2D],
  outWidth: number,
  outHeight: number,
  sampling: 'bilinear' | 'bicubic' = 'bicubic'
): RawBitmap {
  const invH = solveHomography(dstQuad, srcQuad);
  const out = new Uint8ClampedArray(outWidth * outHeight * 4);
  const sampler = sampling === 'bicubic' ? sampleBicubic : sampleBilinear;

  for (let y = 0; y < outHeight; y++) {
    const h0y = invH[1] * y + invH[2];
    const h3y = invH[4] * y + invH[5];
    const h6y = invH[7] * y + invH[8];

    for (let x = 0; x < outWidth; x++) {
      const w = invH[6] * x + h6y;
      if (Math.abs(w) < 1e-8) continue;
      const sx = (invH[0] * x + h0y) / w;
      const sy = (invH[3] * x + h3y) / w;

      if (sx < 0 || sy < 0 || sx > src.width - 1 || sy > src.height - 1) {
        continue;
      }
      sampler(src, sx, sy, out, (y * outWidth + x) * 4);
    }
  }

  return { width: outWidth, height: outHeight, data: out };
}

/**
 * Computes the largest axis-aligned rectangle of the same aspect ratio (or largest area)
 * inscribed inside a rectangle (w, h) rotated by `angleDeg` degrees so no blank corners appear.
 */
export function computeRotatedInnerBounds(w: number, h: number, angleDeg: number): { width: number; height: number } {
  const rad = Math.abs((angleDeg * Math.PI) / 180) % Math.PI;
  const a = rad > Math.PI / 2 ? Math.PI - rad : rad;
  if (a < 1e-6) return { width: Math.round(w), height: Math.round(h) };

  const sinA = Math.sin(a);
  const cosA = Math.cos(a);
  const widthIsLonger = w >= h;
  const sideLong = widthIsLonger ? w : h;
  const sideShort = widthIsLonger ? h : w;

  let wr: number;
  let hr: number;
  if (sideShort <= 2 * sinA * cosA * sideLong || Math.abs(sinA - cosA) < 1e-6) {
    const x = 0.5 * sideShort;
    wr = widthIsLonger ? x / sinA : x / cosA;
    hr = widthIsLonger ? x / cosA : x / sinA;
  } else {
    const cos2a = cosA * cosA - sinA * sinA;
    wr = (w * cosA - h * sinA) / cos2a;
    hr = (h * cosA - w * sinA) / cos2a;
  }

  return {
    width: Math.max(1, Math.floor(wr)),
    height: Math.max(1, Math.floor(hr)),
  };
}
