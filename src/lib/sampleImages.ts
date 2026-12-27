export type SamplePreset =
  | 'barn-portrait'
  | 'pig-cutout'
  | 'watermarked-landscape'
  | 'tilted-document'
  | 'group-portrait'
  | 'sunset-raw'
  | 'pixel-pig';

export function createSampleCanvas(preset: SamplePreset = 'barn-portrait', width = 960, height = 640): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  if (preset === 'pig-cutout') {
    // High-contrast studio backdrop ideal for testing background removal
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(0, 0, width, height);
    drawHeroPigScene(ctx, width, height, false);
    return canvas;
  }

  if (preset === 'tilted-document') {
    ctx.fillStyle = '#6B4E3D';
    ctx.fillRect(0, 0, width, height);
    // Wood grain lines
    ctx.strokeStyle = 'rgba(40,22,12,0.25)';
    ctx.lineWidth = 4;
    for (let y = 20; y < height; y += 36) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(width * 0.3, y + 8, width * 0.7, y - 8, width, y + 4);
      ctx.stroke();
    }
    // Skewed paper poster
    ctx.save();
    ctx.fillStyle = '#FFF9F2';
    ctx.strokeStyle = '#3B1F16';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(width * 0.22, height * 0.14);
    ctx.lineTo(width * 0.82, height * 0.22);
    ctx.lineTo(width * 0.74, height * 0.88);
    ctx.lineTo(width * 0.14, height * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.translate(width * 0.48, height * 0.49);
    ctx.rotate(0.11);
    ctx.fillStyle = '#FF5470';
    ctx.font = 'bold 42px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PIGTURE RECEIPT', 0, -95);
    ctx.fillStyle = '#3B1F16';
    ctx.font = '600 22px Nunito, sans-serif';
    ctx.fillText('1x Golden Truffle ......... $12.00', 0, -25);
    ctx.fillText('2x Rainbow Paint ......... $18.50', 0, 18);
    ctx.fillText('1x Magic Snout Brush ..... $0.00', 0, 61);
    ctx.strokeStyle = '#FF85B3';
    ctx.lineWidth = 4;
    ctx.strokeRect(-180, -145, 360, 250);
    ctx.restore();
    return canvas;
  }

  if (preset === 'group-portrait') {
    // Warm sunlit park with three illustrated human-like stylized portrait faces for Blur Faces
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#93C5FD');
    sky.addColorStop(0.55, '#FEF3C7');
    sky.addColorStop(1, '#86EFAC');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#57CC99';
    ctx.beginPath();
    ctx.ellipse(width * 0.5, height * 0.96, width * 0.65, height * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    const people = [
      { cx: width * 0.27, cy: height * 0.46, r: 68, skin: '#F2C1A0', hair: '#3B1F16', shirt: '#FF5470' },
      { cx: width * 0.52, cy: height * 0.42, r: 74, skin: '#D99B72', hair: '#1E1B4B', shirt: '#38BDF8' },
      { cx: width * 0.76, cy: height * 0.48, r: 64, skin: '#F7D3BA', hair: '#92400E', shirt: '#FFD23F' },
    ];
    for (const p of people) {
      // Shoulders
      ctx.fillStyle = p.shirt;
      ctx.beginPath();
      ctx.ellipse(p.cx, p.cy + p.r * 1.9, p.r * 1.3, p.r * 1.1, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3B1F16';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Hair back
      ctx.fillStyle = p.hair;
      ctx.beginPath();
      ctx.arc(p.cx, p.cy - 6, p.r * 1.08, 0, Math.PI * 2);
      ctx.fill();

      // Face oval
      ctx.fillStyle = p.skin;
      ctx.beginPath();
      ctx.ellipse(p.cx, p.cy + 6, p.r * 0.88, p.r * 1.02, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3B1F16';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      // Eyes
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(p.cx - p.r * 0.3, p.cy - 4, 11, 8, 0, 0, Math.PI * 2);
      ctx.ellipse(p.cx + p.r * 0.3, p.cy - 4, 11, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#231815';
      ctx.beginPath();
      ctx.arc(p.cx - p.r * 0.3, p.cy - 4, 5, 0, Math.PI * 2);
      ctx.arc(p.cx + p.r * 0.3, p.cy - 4, 5, 0, Math.PI * 2);
      ctx.fill();

      // Nose & smile
      ctx.strokeStyle = '#8C5239';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p.cx, p.cy - 2);
      ctx.lineTo(p.cx - 4, p.cy + 16);
      ctx.lineTo(p.cx + 5, p.cy + 18);
      ctx.stroke();

      ctx.strokeStyle = '#9F3A38';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(p.cx, p.cy + 26, p.r * 0.28, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
    return canvas;
  }

  if (preset === 'pixel-pig') {
    canvas.width = 64;
    canvas.height = 64;
    const pctx = canvas.getContext('2d')!;
    pctx.fillStyle = '#38BDF8';
    pctx.fillRect(0, 0, 64, 64);
    pctx.fillStyle = '#57CC99';
    pctx.fillRect(0, 48, 64, 16);
    const drawPx = (x: number, y: number, w: number, h: number, color: string) => {
      pctx.fillStyle = color;
      pctx.fillRect(x, y, w, h);
    };
    drawPx(14, 12, 8, 8, '#FF85B3');
    drawPx(42, 12, 8, 8, '#FF85B3');
    drawPx(16, 16, 32, 30, '#FFB8D9');
    drawPx(22, 24, 4, 4, '#3B1F16');
    drawPx(38, 24, 4, 4, '#3B1F16');
    drawPx(24, 30, 16, 10, '#FF85B3');
    drawPx(27, 33, 3, 4, '#3B1F16');
    drawPx(34, 33, 3, 4, '#3B1F16');
    return canvas;
  }

  if (preset === 'sunset-raw' || preset === 'watermarked-landscape') {
    // Vivid sunset meadow for RAW grading & watermark removal
    const sky = ctx.createLinearGradient(0, 0, 0, height * 0.72);
    sky.addColorStop(0, '#1D3557');
    sky.addColorStop(0.4, '#E76F51');
    sky.addColorStop(0.75, '#F4A261');
    sky.addColorStop(1, '#FFD23F');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Sun glow
    const sun = ctx.createRadialGradient(width * 0.68, height * 0.44, 10, width * 0.68, height * 0.44, 180);
    sun.addColorStop(0, '#FFFBEB');
    sun.addColorStop(0.35, 'rgba(255,210,63,0.85)');
    sun.addColorStop(1, 'rgba(255,210,63,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, width, height);

    // Distant purple hills
    ctx.fillStyle = '#4A3F6B';
    ctx.beginPath();
    ctx.moveTo(0, height * 0.66);
    ctx.quadraticCurveTo(width * 0.25, height * 0.46, width * 0.52, height * 0.62);
    ctx.quadraticCurveTo(width * 0.8, height * 0.48, width, height * 0.63);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    // Lush foreground hills
    ctx.fillStyle = '#2A9D8F';
    ctx.beginPath();
    ctx.moveTo(0, height * 0.74);
    ctx.quadraticCurveTo(width * 0.35, height * 0.6, width * 0.72, height * 0.74);
    ctx.quadraticCurveTo(width * 0.88, height * 0.8, width, height * 0.72);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    // Barn silhouette
    ctx.fillStyle = '#C1121F';
    ctx.fillRect(width * 0.16, height * 0.56, 120, 86);
    ctx.beginPath();
    ctx.moveTo(width * 0.14, height * 0.56);
    ctx.lineTo(width * 0.16 + 60, height * 0.47);
    ctx.lineTo(width * 0.16 + 136, height * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFF9F2';
    ctx.fillRect(width * 0.16 + 44, height * 0.56 + 38, 32, 48);

    // Extra blemish dots + watermark stamp on watermarked preset
    if (preset === 'watermarked-landscape') {
      ctx.save();
      ctx.translate(width * 0.54, height * 0.5);
      ctx.rotate(-0.22);
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.font = 'bold 58px Fredoka, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SAMPLE WATERMARK', 0, 0);
      ctx.restore();

      // Small dust/blemish spots to test spot healing
      ctx.fillStyle = '#3B1F16';
      ctx.beginPath();
      ctx.arc(width * 0.34, height * 0.3, 9, 0, Math.PI * 2);
      ctx.arc(width * 0.76, height * 0.34, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    return canvas;
  }

  // Default: Barn Portrait with cute PigTure cartoon hero
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#7DD3FC');
  sky.addColorStop(0.65, '#FEF9C3');
  sky.addColorStop(1, '#BBF7D0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Clouds
  ctx.fillStyle = '#FFFFFF';
  for (const [cx, cy, s] of [
    [180, 120, 1],
    [760, 100, 1.15],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 34 * s, 0, Math.PI * 2);
    ctx.arc(cx + 34 * s, cy - 12 * s, 42 * s, 0, Math.PI * 2);
    ctx.arc(cx + 74 * s, cy, 32 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // Meadow
  ctx.fillStyle = '#57CC99';
  ctx.beginPath();
  ctx.ellipse(width * 0.5, height * 0.96, width * 0.7, height * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 5;
  ctx.stroke();

  drawHeroPigScene(ctx, width, height, true);
  return canvas;
}

function drawHeroPigScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  withProps: boolean
) {
  const cx = width * 0.5;
  const cy = height * 0.53;
  const r = Math.min(width, height) * 0.25;

  // Body
  ctx.fillStyle = '#FFB8D9';
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.85, r * 0.88, r * 0.65, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Ears
  ctx.fillStyle = '#FF85B3';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.78, cy - r * 0.45);
  ctx.quadraticCurveTo(cx - r * 1.15, cy - r * 1.15, cx - r * 0.28, cy - r * 0.86);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx + r * 0.78, cy - r * 0.45);
  ctx.quadraticCurveTo(cx + r * 1.15, cy - r * 1.15, cx + r * 0.28, cy - r * 0.86);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.fillStyle = '#FFB8D9';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cheeks
  ctx.fillStyle = 'rgba(255, 84, 112, 0.35)';
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.56, cy + r * 0.16, r * 0.18, r * 0.12, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + r * 0.56, cy + r * 0.16, r * 0.18, r * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes
  ctx.fillStyle = '#3B1F16';
  ctx.beginPath();
  ctx.arc(cx - r * 0.35, cy - r * 0.16, r * 0.11, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.35, cy - r * 0.16, r * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(cx - r * 0.31, cy - r * 0.2, r * 0.04, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.39, cy - r * 0.2, r * 0.04, 0, Math.PI * 2);
  ctx.fill();

  // Snout
  ctx.fillStyle = '#FF85B3';
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.18, r * 0.38, r * 0.27, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#3B1F16';
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.13, cy + r * 0.18, r * 0.07, r * 0.11, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + r * 0.13, cy + r * 0.18, r * 0.07, r * 0.11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Artist Beret
  if (withProps) {
    ctx.fillStyle = '#FF5470';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.08, cy - r * 0.94, r * 0.72, r * 0.26, -0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Flowers
    for (const [fx, fy, c] of [
      [width * 0.15, height * 0.82, '#FFD23F'],
      [width * 0.84, height * 0.8, '#FF5470'],
      [width * 0.78, height * 0.88, '#FFFFFF'],
    ] as const) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(fx, fy, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

export function createSampleBlob(preset: SamplePreset = 'barn-portrait'): Promise<Blob> {
  const canvas = createSampleCanvas(preset);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not generate sample blob'));
    }, 'image/png');
  });
}
