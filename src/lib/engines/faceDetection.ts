export interface PrivacyRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  shape: 'rect' | 'ellipse';
  enabled: boolean;
  source: 'auto' | 'manual';
}

export type RedactionStyle = 'blur' | 'pixelate' | 'censor-black' | 'censor-pink' | 'pig-snout';

/**
 * Offline skin-tone & oval cluster heuristic fallback so Auto-Detect Faces works
 * reliably even when offline or on stylized cartoon portraits.
 */
export function heuristicDetectFaces(canvas: HTMLCanvasElement): PrivacyRegion[] {
  const maxDim = 240;
  const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
  const sw = Math.max(32, Math.round(canvas.width * scale));
  const sh = Math.max(32, Math.round(canvas.height * scale));
  const tmp = document.createElement('canvas');
  tmp.width = sw;
  tmp.height = sh;
  const ctx = tmp.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0, sw, sh);
  const { data } = ctx.getImageData(0, 0, sw, sh);

  // YCbCr skin-color mask
  const skin = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    if (r > 70 && g > 40 && b > 20 && r > g && r > b && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 175) {
      skin[i] = 1;
    }
  }

  // Connected components BFS
  const visited = new Uint8Array(sw * sh);
  const regions: PrivacyRegion[] = [];
  const minPixels = Math.max(45, Math.round(sw * sh * 0.008));

  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const start = y * sw + x;
      if (!skin[start] || visited[start]) continue;
      const queue = [start];
      visited[start] = 1;
      let minX = x, maxX = x, minY = y, maxY = y, count = 0;

      while (queue.length > 0) {
        const idx = queue.pop()!;
        count++;
        const px = idx % sw;
        const py = (idx - px) / sw;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;

        for (const n of [idx - 1, idx + 1, idx - sw, idx + sw]) {
          if (n < 0 || n >= sw * sh || visited[n] || !skin[n]) continue;
          const nx = n % sw;
          if (Math.abs(nx - px) > 1) continue;
          visited[n] = 1;
          queue.push(n);
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const aspect = bw / Math.max(1, bh);
      if (count >= minPixels && aspect >= 0.45 && aspect <= 1.85 && bw >= 12 && bh >= 14) {
        const padX = bw * 0.12;
        const padY = bh * 0.14;
        regions.push({
          id: `face-auto-${regions.length + 1}`,
          x: Math.max(0, Math.round((minX - padX) / scale)),
          y: Math.max(0, Math.round((minY - padY) / scale)),
          w: Math.min(canvas.width, Math.round((bw + padX * 2) / scale)),
          h: Math.min(canvas.height, Math.round((bh + padY * 2) / scale)),
          shape: 'ellipse',
          enabled: true,
          source: 'auto',
        });
      }
    }
  }

  return regions.slice(0, 12);
}

/**
 * Attempts client-side MediaPipe FaceDetector on-demand, falling back cleanly to heuristic detection
 * if WebAssembly/CDN model files are offline or blocked.
 */
export async function detectFacesClientSide(
  canvas: HTMLCanvasElement,
  onStatus?: (msg: string) => void
): Promise<{ regions: PrivacyRegion[]; method: 'mediapipe' | 'heuristic' }> {
  try {
    onStatus?.('Scanning for faces privately on your device...');
    const vision = await import('@mediapipe/tasks-vision');
    const fileset = await vision.FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
    );
    const detector = await vision.FaceDetector.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath:
          'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
      },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.35,
    });
    const res = detector.detect(canvas);
    detector.close();
    const detected: PrivacyRegion[] = (res.detections ?? [])
      .map((d, idx): PrivacyRegion | null => {
        const bb = d.boundingBox;
        if (!bb) return null;
        return {
          id: `face-mp-${idx + 1}`,
          x: Math.max(0, Math.round(bb.originX - bb.width * 0.1)),
          y: Math.max(0, Math.round(bb.originY - bb.height * 0.15)),
          w: Math.round(bb.width * 1.2),
          h: Math.round(bb.height * 1.25),
          shape: 'ellipse',
          enabled: true,
          source: 'auto',
        };
      })
      .filter((x): x is PrivacyRegion => x !== null);

    if (detected.length > 0) {
      onStatus?.(`Found ${detected.length} face(s) right on your device! Tap any box to turn it on/off.`);
      return { regions: detected, method: 'mediapipe' };
    }
  } catch {
    // Fall back cleanly to offline heuristic detector
  }

  onStatus?.('Scanning for faces offline...');
  const fallback = heuristicDetectFaces(canvas);
  onStatus?.(
    fallback.length > 0
      ? `Found ${fallback.length} face(s)! Tap any box to turn it on/off, or drag to cover more spots.`
      : 'No faces spotted automatically — drag right on the photo to blur or stick a piggy over any spot!'
  );
  return { regions: fallback, method: 'heuristic' };
}

/** Renders all enabled privacy regions onto a clean output canvas. */
export function renderRedactedCanvas(
  source: HTMLCanvasElement,
  regions: PrivacyRegion[],
  style: RedactionStyle,
  intensity = 18
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(source, 0, 0);

  for (const r of regions) {
    if (!r.enabled || r.w <= 2 || r.h <= 2) continue;
    ctx.save();
    ctx.beginPath();
    if (r.shape === 'ellipse') {
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
    } else {
      ctx.rect(r.x, r.y, r.w, r.h);
    }
    ctx.clip();

    if (style === 'blur') {
      // Multi-pass blurred crop draw so blur works across every browser cleanly
      const blurPx = Math.max(4, Math.round(intensity));
      ctx.filter = `blur(${blurPx}px)`;
      const pad = blurPx * 2;
      ctx.drawImage(
        source,
        Math.max(0, r.x - pad),
        Math.max(0, r.y - pad),
        Math.min(source.width, r.w + pad * 2),
        Math.min(source.height, r.h + pad * 2),
        Math.max(0, r.x - pad),
        Math.max(0, r.y - pad),
        Math.min(source.width, r.w + pad * 2),
        Math.min(source.height, r.h + pad * 2)
      );
      ctx.filter = 'none';
    } else if (style === 'pixelate') {
      const block = Math.max(4, Math.round(intensity * 0.9));
      const pw = Math.max(2, Math.round(r.w / block));
      const ph = Math.max(2, Math.round(r.h / block));
      const tiny = document.createElement('canvas');
      tiny.width = pw;
      tiny.height = ph;
      const tctx = tiny.getContext('2d')!;
      tctx.imageSmoothingEnabled = false;
      tctx.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, pw, ph);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny, 0, 0, pw, ph, r.x, r.y, r.w, r.h);
      ctx.imageSmoothingEnabled = true;
    } else if (style === 'censor-black' || style === 'censor-pink') {
      ctx.fillStyle = style === 'censor-black' ? '#18181B' : '#FF85B3';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      if (style === 'censor-pink') {
        ctx.fillStyle = '#3B1F16';
        ctx.font = `bold ${Math.max(12, Math.round(r.h * 0.22))}px Fredoka, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('OINK!', r.x + r.w / 2, r.y + r.h / 2);
      }
    } else if (style === 'pig-snout') {
      ctx.restore(); // Draw full cartoon pig head unclipped over the face!
      drawCartoonPigFaceSticker(ctx, r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w, r.h) * 0.56);
      continue;
    }

    ctx.restore();
  }

  return out;
}

function drawCartoonPigFaceSticker(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  ctx.save();
  ctx.strokeStyle = '#3B1F16';
  ctx.lineWidth = Math.max(2.5, radius * 0.075);

  // Ears
  ctx.fillStyle = '#FF85B3';
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.72, cy - radius * 0.42);
  ctx.quadraticCurveTo(cx - radius * 1.1, cy - radius * 1.1, cx - radius * 0.24, cy - radius * 0.85);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx + radius * 0.72, cy - radius * 0.42);
  ctx.quadraticCurveTo(cx + radius * 1.1, cy - radius * 1.1, cx + radius * 0.24, cy - radius * 0.85);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.fillStyle = '#FFB8D9';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Sunglasses / happy eyes
  ctx.fillStyle = '#3B1F16';
  ctx.beginPath();
  ctx.arc(cx - radius * 0.34, cy - radius * 0.16, radius * 0.12, 0, Math.PI * 2);
  ctx.arc(cx + radius * 0.34, cy - radius * 0.16, radius * 0.12, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(cx - radius * 0.3, cy - radius * 0.2, radius * 0.045, 0, Math.PI * 2);
  ctx.arc(cx + radius * 0.38, cy - radius * 0.2, radius * 0.045, 0, Math.PI * 2);
  ctx.fill();

  // Snout
  ctx.fillStyle = '#FF85B3';
  ctx.beginPath();
  ctx.ellipse(cx, cy + radius * 0.2, radius * 0.42, radius * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Nostrils
  ctx.fillStyle = '#3B1F16';
  ctx.beginPath();
  ctx.ellipse(cx - radius * 0.14, cy + radius * 0.2, radius * 0.08, radius * 0.12, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + radius * 0.14, cy + radius * 0.2, radius * 0.08, radius * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
