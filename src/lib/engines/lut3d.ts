import type { RawBitmap } from './resample';

export interface CubeLUT3D {
  title: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** RGB float triples in standard .cube order: r fastest, then g, then b */
  table: Float32Array;
}

export function parseCubeLUT(text: string): CubeLUT3D {
  const lines = text.split(/\r?\n/);
  let title = 'Custom .cube LUT';
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('TITLE')) {
      title = line.replace(/^TITLE\s+/, '').replace(/^"|"$/g, '') || title;
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      size = parseInt(line.split(/\s+/)[1], 10);
      continue;
    }
    if (line.startsWith('DOMAIN_MIN')) {
      const p = line.split(/\s+/).slice(1).map(Number);
      if (p.length >= 3) domainMin = [p[0], p[1], p[2]];
      continue;
    }
    if (line.startsWith('DOMAIN_MAX')) {
      const p = line.split(/\s+/).slice(1).map(Number);
      if (p.length >= 3) domainMax = [p[0], p[1], p[2]];
      continue;
    }
    if (/^[+-]?\d/.test(line) || line.startsWith('.')) {
      const parts = line.split(/\s+/);
      if (parts.length >= 3) {
        const r = parseFloat(parts[0]);
        const g = parseFloat(parts[1]);
        const b = parseFloat(parts[2]);
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
          values.push(r, g, b);
        }
      }
    }
  }

  if (size <= 1) {
    const inferred = Math.round(Math.cbrt(values.length / 3));
    if (inferred > 1 && inferred * inferred * inferred * 3 === values.length) {
      size = inferred;
    } else {
      throw new Error('Invalid .cube LUT: missing or mismatched LUT_3D_SIZE');
    }
  }

  const expected = size * size * size * 3;
  if (values.length < expected) {
    throw new Error(`Invalid .cube LUT: expected ${expected / 3} entries for size ${size}, got ${values.length / 3}`);
  }

  return {
    title,
    size,
    domainMin,
    domainMax,
    table: new Float32Array(values.slice(0, expected)),
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function sampleLUT3DTrilinear(lut: CubeLUT3D, rIn: number, gIn: number, bIn: number): [number, number, number] {
  const { size, domainMin, domainMax, table } = lut;
  const nr = clamp01((rIn - domainMin[0]) / Math.max(1e-6, domainMax[0] - domainMin[0])) * (size - 1);
  const ng = clamp01((gIn - domainMin[1]) / Math.max(1e-6, domainMax[1] - domainMin[1])) * (size - 1);
  const nb = clamp01((bIn - domainMin[2]) / Math.max(1e-6, domainMax[2] - domainMin[2])) * (size - 1);

  const r0 = Math.floor(nr);
  const g0 = Math.floor(ng);
  const b0 = Math.floor(nb);
  const r1 = Math.min(size - 1, r0 + 1);
  const g1 = Math.min(size - 1, g0 + 1);
  const b1 = Math.min(size - 1, b0 + 1);

  const fr = nr - r0;
  const fg = ng - g0;
  const fb = nb - b0;

  const idx = (r: number, g: number, b: number) => ((b * size + g) * size + r) * 3;
  const c000 = idx(r0, g0, b0);
  const c100 = idx(r1, g0, b0);
  const c010 = idx(r0, g1, b0);
  const c110 = idx(r1, g1, b0);
  const c001 = idx(r0, g0, b1);
  const c101 = idx(r1, g0, b1);
  const c011 = idx(r0, g1, b1);
  const c111 = idx(r1, g1, b1);

  const out: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c00 = table[c000 + ch] * (1 - fr) + table[c100 + ch] * fr;
    const c10 = table[c010 + ch] * (1 - fr) + table[c110 + ch] * fr;
    const c01 = table[c001 + ch] * (1 - fr) + table[c101 + ch] * fr;
    const c11 = table[c011 + ch] * (1 - fr) + table[c111 + ch] * fr;
    const c0 = c00 * (1 - fg) + c10 * fg;
    const c1 = c01 * (1 - fg) + c11 * fg;
    out[ch] = clamp01(c0 * (1 - fb) + c1 * fb);
  }
  return out;
}

export function applyLUT3D(src: RawBitmap, lut: CubeLUT3D, intensity = 1): RawBitmap {
  const out = new Uint8ClampedArray(src.data.length);
  const amt = clamp01(intensity);
  const invAmt = 1 - amt;
  const d = src.data;

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255;
    const g = d[i + 1] / 255;
    const b = d[i + 2] / 255;
    const [lr, lg, lb] = sampleLUT3DTrilinear(lut, r, g, b);
    out[i] = Math.round((r * invAmt + lr * amt) * 255);
    out[i + 1] = Math.round((g * invAmt + lg * amt) * 255);
    out[i + 2] = Math.round((b * invAmt + lb * amt) * 255);
    out[i + 3] = d[i + 3];
  }
  return { width: src.width, height: src.height, data: out };
}

export function buildProceduralLUT(
  title: string,
  transform: (r: number, g: number, b: number) => [number, number, number],
  size = 17
): CubeLUT3D {
  const table = new Float32Array(size * size * size * 3);
  let p = 0;
  for (let bi = 0; bi < size; bi++) {
    const b = bi / (size - 1);
    for (let gi = 0; gi < size; gi++) {
      const g = gi / (size - 1);
      for (let ri = 0; ri < size; ri++) {
        const r = ri / (size - 1);
        const [or, og, ob] = transform(r, g, b);
        table[p++] = clamp01(or);
        table[p++] = clamp01(og);
        table[p++] = clamp01(ob);
      }
    }
  }
  return { title, size, domainMin: [0, 0, 0], domainMax: [1, 1, 1], table };
}

function sCurve(v: number, strength = 0.25): number {
  const s = v * v * (3 - 2 * v);
  return v * (1 - strength) + s * strength;
}

export interface BuiltinLUTPreset {
  id: string;
  name: string;
  category: string;
  swatch: [string, string];
  build: () => CubeLUT3D;
}

export const BUILTIN_LUTS: BuiltinLUTPreset[] = [
  {
    id: 'none',
    name: 'Original (No Filter)',
    category: 'Original',
    swatch: ['#FFE4EE', '#FFFFFF'],
    build: () => buildProceduralLUT('Original', (r, g, b) => [r, g, b]),
  },
  {
    id: 'teal-orange',
    name: 'Cinematic Teal & Orange',
    category: 'Cinema',
    swatch: ['#0EA5A4', '#FB923C'],
    build: () =>
      buildProceduralLUT('Cinematic Teal & Orange', (r, g, b) => {
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        const warm = Math.max(0, (l - 0.35) * 1.3);
        const cool = Math.max(0, (0.55 - l) * 1.3);
        return [
          sCurve(r + warm * 0.14 - cool * 0.08, 0.35),
          sCurve(g + warm * 0.03 + cool * 0.04, 0.3),
          sCurve(b - warm * 0.11 + cool * 0.14, 0.35),
        ];
      }),
  },
  {
    id: 'golden-hour',
    name: 'Golden Hour Glow',
    category: 'Warm',
    swatch: ['#F59E0B', '#FDE68A'],
    build: () =>
      buildProceduralLUT('Golden Hour Glow', (r, g, b) => [
        sCurve(r * 1.09 + 0.03, 0.2),
        sCurve(g * 1.03 + 0.015, 0.2),
        sCurve(b * 0.87 + 0.01, 0.2),
      ]),
  },
  {
    id: 'vintage-film',
    name: 'Vintage Kodak Film',
    category: 'Film',
    swatch: ['#D97706', '#FEF3C7'],
    build: () =>
      buildProceduralLUT('Vintage Kodak Film', (r, g, b) => [
        0.05 + sCurve(r, 0.3) * 0.91 + 0.04 * g,
        0.04 + sCurve(g, 0.25) * 0.9,
        0.06 + sCurve(b, 0.2) * 0.82,
      ]),
  },
  {
    id: 'moody-matte',
    name: 'Moody Matte Fade',
    category: 'Film',
    swatch: ['#475569', '#94A3B8'],
    build: () =>
      buildProceduralLUT('Moody Matte Fade', (r, g, b) => {
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        return [
          0.08 + (r * 0.78 + l * 0.22) * 0.84,
          0.08 + (g * 0.8 + l * 0.2) * 0.85,
          0.11 + (b * 0.82 + l * 0.18) * 0.84,
        ];
      }),
  },
  {
    id: 'pastel-piglet',
    name: 'Pastel Piglet Pop',
    category: 'Playful',
    swatch: ['#FF85B3', '#FFD23F'],
    build: () =>
      buildProceduralLUT('Pastel Piglet Pop', (r, g, b) => [
        0.06 + r * 0.96 + 0.05 * (1 - r),
        0.05 + g * 0.91 + 0.03 * r,
        0.07 + b * 0.95 + 0.04 * (1 - g),
      ]),
  },
  {
    id: 'noir-contrast',
    name: 'Noir High-Contrast',
    category: 'B&W',
    swatch: ['#111827', '#E5E7EB'],
    build: () =>
      buildProceduralLUT('Noir High-Contrast', (r, g, b) => {
        const l = sCurve(0.28 * r + 0.62 * g + 0.1 * b, 0.75);
        return [l, l, l * 1.02];
      }),
  },
  {
    id: 'cyberpunk-neon',
    name: 'Cyberpunk Neon',
    category: 'Creative',
    swatch: ['#EC4899', '#06B6D4'],
    build: () =>
      buildProceduralLUT('Cyberpunk Neon', (r, g, b) => [
        sCurve(r * 1.15 + b * 0.12 - 0.05, 0.45),
        sCurve(g * 0.92 + b * 0.08, 0.35),
        sCurve(b * 1.18 + 0.08, 0.45),
      ]),
  },
  {
    id: 'comic-halftone',
    name: 'Comic Pop Punch',
    category: 'Playful',
    swatch: ['#FF5470', '#38BDF8'],
    build: () =>
      buildProceduralLUT('Comic Pop Punch', (r, g, b) => {
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        return [
          sCurve(l + (r - l) * 1.45, 0.55),
          sCurve(l + (g - l) * 1.42, 0.55),
          sCurve(l + (b - l) * 1.45, 0.55),
        ];
      }),
  },
  {
    id: 'fuji-velvia',
    name: 'Lush Pasture Emerald',
    category: 'Nature',
    swatch: ['#10B981', '#38BDF8'],
    build: () =>
      buildProceduralLUT('Lush Pasture Emerald', (r, g, b) => [
        sCurve(r * 1.02, 0.35),
        sCurve(g * 1.1 + 0.02, 0.4),
        sCurve(b * 1.06, 0.35),
      ]),
  },
  {
    id: 'sepia-barn',
    name: 'Antique Barn Sepia',
    category: 'Film',
    swatch: ['#92400E', '#FDE68A'],
    build: () =>
      buildProceduralLUT('Antique Barn Sepia', (r, g, b) => {
        const l = 0.3 * r + 0.59 * g + 0.11 * b;
        return [
          sCurve(l * 1.12 + 0.06, 0.25),
          sCurve(l * 0.96 + 0.03, 0.25),
          sCurve(l * 0.76 + 0.01, 0.25),
        ];
      }),
  },
  {
    id: 'arctic-blue',
    name: 'Arctic Frost Crisp',
    category: 'Cool',
    swatch: ['#38BDF8', '#E0F2FE'],
    build: () =>
      buildProceduralLUT('Arctic Frost Crisp', (r, g, b) => [
        sCurve(r * 0.91, 0.3),
        sCurve(g * 1.01 + 0.01, 0.3),
        sCurve(b * 1.12 + 0.04, 0.3),
      ]),
  },
  {
    id: 'strawberry-milk',
    name: 'Strawberry Milkshake',
    category: 'Playful',
    swatch: ['#FB7185', '#FFE4E6'],
    build: () =>
      buildProceduralLUT('Strawberry Milkshake', (r, g, b) => [
        0.08 + sCurve(r, 0.15) * 0.94,
        0.05 + sCurve(g, 0.15) * 0.87,
        0.08 + sCurve(b, 0.15) * 0.91,
      ]),
  },
];
