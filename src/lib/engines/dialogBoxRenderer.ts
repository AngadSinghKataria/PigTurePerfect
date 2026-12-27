import {
  ALL_RESIZE_HANDLES,
  computeCustomImageDrawRect,
  getBoxBounds,
  getHandlePositions,
  getTextBounds,
  getTextPosition,
  type BoxBounds,
  type DialogBoxGeometry,
  type DialogBoxStyle,
  type HitTarget,
  type TailDirection,
  type TextMetricsBox,
} from './dialogBox';

export interface TextStyleConfig {
  text: string;
  fontFamily: string;
  fontSize: number;
  curveRadius: number;
  letterSpacing: number;
  lineHeight: number;
  fill1: string;
  fill2: string;
  useGradient: boolean;
  stroke1Color: string;
  stroke1W: number;
  stroke2Color: string;
  stroke2W: number;
  shadowOffset: number;
}

export interface OverlayRenderParams {
  canvasWidth: number;
  canvasHeight: number;
  bgCanvas: HTMLCanvasElement | null;
  transparentBg: boolean;
  textStyle: TextStyleConfig;
  boxGeometry: DialogBoxGeometry;
  boxStyle: DialogBoxStyle;
  customBoxImage: HTMLImageElement | null;
}

export interface OverlayGuideOptions {
  showOverlayGuides: boolean;
  hoveredTarget?: HitTarget;
  activeTarget?: HitTarget;
}

export function measureStyledText(
  ctx: CanvasRenderingContext2D,
  textStyle: TextStyleConfig
): TextMetricsBox {
  const { text, fontFamily, fontSize, letterSpacing, lineHeight, curveRadius, stroke1W, stroke2W } =
    textStyle;
  ctx.save();
  ctx.font = `800 ${fontSize}px "${fontFamily}", Fredoka, sans-serif`;

  const lines = (text || 'Oink!').split('\n');
  const strokePad = stroke1W + stroke2W * 2;

  if (Math.abs(curveRadius) < 4) {
    let maxW = 0;
    for (const line of lines) {
      if (letterSpacing === 0) {
        maxW = Math.max(maxW, ctx.measureText(line).width);
      } else {
        const chars = Array.from(line);
        const w =
          chars.reduce((acc, ch) => acc + ctx.measureText(ch).width + letterSpacing, 0) -
          (chars.length > 0 ? letterSpacing : 0);
        maxW = Math.max(maxW, w);
      }
    }
    const totalH = Math.max(1, lines.length - 1) * fontSize * lineHeight + fontSize;
    ctx.restore();
    return {
      width: Math.max(24, Math.ceil(maxW + strokePad)),
      height: Math.max(24, Math.ceil(totalH + strokePad)),
    };
  }

  // Curved / arched text bounds estimate
  const flat = lines.join(' ');
  const chars = Array.from(flat);
  const R = (1400 / Math.max(8, Math.abs(curveRadius))) * 12;
  const widths = chars.map((ch) => ctx.measureText(ch).width + letterSpacing);
  const totalArc = widths.reduce((a, b) => a + b, 0);
  const halfAngle = Math.min(Math.PI / 2.2, totalArc / R / 2);
  const chordWidth = Math.max(totalArc * 0.72, 2 * R * Math.sin(halfAngle) + fontSize * 0.6);
  const sagitta = R * (1 - Math.cos(halfAngle));
  ctx.restore();
  return {
    width: Math.max(24, Math.ceil(chordWidth + strokePad)),
    height: Math.max(24, Math.ceil(fontSize + sagitta + strokePad)),
  };
}

function hexToRgba(hex: string, opacity: number): string {
  const clamped = Math.max(0, Math.min(1, opacity));
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${clamped})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${clamped})`;
  }
  return hex;
}

function traceRoundedRectWithTail(
  ctx: CanvasRenderingContext2D,
  bounds: BoxBounds,
  radius: number,
  tail: TailDirection
): void {
  const { left: x, top: y, width: w, height: h } = bounds;
  const r = Math.max(0, Math.min(radius, w / 2 - 1, h / 2 - 1));
  const tailW = Math.min(36, Math.max(18, w * 0.1));
  const tailH = Math.min(40, Math.max(22, h * 0.24));
  const availSpan = w - r * 2;
  const canDrawTail = tail !== 'none' && availSpan >= tailW + 12;

  const leftAnchor = x + r + Math.min(availSpan - tailW - 6, Math.max(10, availSpan * 0.16));
  const rightAnchor = x + w - r - tailW - Math.min(availSpan - tailW - 6, Math.max(10, availSpan * 0.16));

  ctx.beginPath();
  ctx.moveTo(x + r, y);

  // Top edge
  if (canDrawTail && tail === 'top-left') {
    ctx.lineTo(leftAnchor, y);
    ctx.lineTo(leftAnchor - 18, y - tailH);
    ctx.lineTo(leftAnchor + tailW, y);
  } else if (canDrawTail && tail === 'top-right') {
    ctx.lineTo(rightAnchor, y);
    ctx.lineTo(rightAnchor + tailW + 18, y - tailH);
    ctx.lineTo(rightAnchor + tailW, y);
  }
  ctx.lineTo(x + w - r, y);
  if (r > 0) ctx.arcTo(x + w, y, x + w, y + r, r);

  // Right edge
  ctx.lineTo(x + w, y + h - r);
  if (r > 0) ctx.arcTo(x + w, y + h, x + w - r, y + h, r);

  // Bottom edge (moving right -> left)
  if (canDrawTail && tail === 'bottom-right') {
    ctx.lineTo(rightAnchor + tailW, y + h);
    ctx.lineTo(rightAnchor + tailW + 18, y + h + tailH);
    ctx.lineTo(rightAnchor, y + h);
  } else if (canDrawTail && tail === 'bottom-left') {
    ctx.lineTo(leftAnchor + tailW, y + h);
    ctx.lineTo(leftAnchor - 18, y + h + tailH);
    ctx.lineTo(leftAnchor, y + h);
  }
  ctx.lineTo(x + r, y + h);
  if (r > 0) ctx.arcTo(x, y + h, x, y + h - r, r);

  // Left edge
  ctx.lineTo(x, y + r);
  if (r > 0) ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function drawThoughtCloud(
  ctx: CanvasRenderingContext2D,
  bounds: BoxBounds,
  style: DialogBoxStyle
): void {
  const { left: x, top: y, width: w, height: h, cx, cy } = bounds;
  const rx = w / 2;
  const ry = h / 2;
  const bumps = Math.max(10, Math.min(20, Math.round((w + h) / 68)));
  const fillRgba = hexToRgba(style.fillColor, style.fillOpacity);

  // Build smooth scalloped cloud perimeter
  ctx.save();
  ctx.beginPath();
  const points: { px: number; py: number }[] = [];
  for (let i = 0; i < bumps; i++) {
    const theta = (i / bumps) * Math.PI * 2;
    points.push({
      px: cx + Math.cos(theta) * rx * 0.9,
      py: cy + Math.sin(theta) * ry * 0.88,
    });
  }
  ctx.moveTo(points[0].px, points[0].py);
  for (let i = 0; i < bumps; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % bumps];
    const midTheta = ((i + 0.5) / bumps) * Math.PI * 2;
    const puffX = cx + Math.cos(midTheta) * rx * 1.12;
    const puffY = cy + Math.sin(midTheta) * ry * 1.16;
    ctx.quadraticCurveTo(puffX, puffY, p2.px, p2.py);
  }
  ctx.closePath();

  if (style.borderWidth > 0) {
    ctx.shadowColor = style.borderColor;
    ctx.shadowOffsetX = 5;
    ctx.shadowOffsetY = 5;
  }
  ctx.fillStyle = fillRgba;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  if (style.borderWidth > 0) {
    ctx.strokeStyle = style.borderColor;
    ctx.lineWidth = style.borderWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Thought trail dots when tailDirection !== 'none'
  if (style.tailDirection !== 'none') {
    const isLeft = style.tailDirection.includes('left');
    const isTop = style.tailDirection.includes('top');
    const dirX = isLeft ? -1 : 1;
    const dirY = isTop ? -1 : 1;
    const startX = isLeft ? x + w * 0.24 : x + w * 0.76;
    const startY = isTop ? y - 6 : y + h + 6;
    const dots = [
      { dx: dirX * 4, dy: dirY * 10, r: 11 },
      { dx: dirX * 18, dy: dirY * 26, r: 7.5 },
      { dx: dirX * 30, dy: dirY * 40, r: 4.5 },
    ];
    for (const d of dots) {
      ctx.beginPath();
      ctx.arc(startX + d.dx, startY + d.dy, d.r, 0, Math.PI * 2);
      ctx.fillStyle = fillRgba;
      ctx.fill();
      if (style.borderWidth > 0) {
        ctx.strokeStyle = style.borderColor;
        ctx.lineWidth = Math.max(2, style.borderWidth * 0.65);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawShoutBurst(
  ctx: CanvasRenderingContext2D,
  bounds: BoxBounds,
  style: DialogBoxStyle
): void {
  const { cx, cy, width: w, height: h } = bounds;
  const spikes = 16;
  const outerRx = w * 0.54;
  const outerRy = h * 0.58;
  const innerRx = w * 0.43;
  const innerRy = h * 0.44;
  const fillRgba = hexToRgba(style.fillColor, style.fillOpacity);

  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const angle = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
    const isOuter = i % 2 === 0;
    const rx = isOuter ? outerRx : innerRx;
    const ry = isOuter ? outerRy : innerRy;
    const px = cx + Math.cos(angle) * rx;
    const py = cy + Math.sin(angle) * ry;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  if (style.borderWidth > 0) {
    ctx.shadowColor = style.borderColor;
    ctx.shadowOffsetX = 6;
    ctx.shadowOffsetY = 6;
  }
  ctx.fillStyle = fillRgba;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  if (style.borderWidth > 0) {
    ctx.strokeStyle = style.borderColor;
    ctx.lineWidth = style.borderWidth;
    ctx.lineJoin = 'miter';
    ctx.stroke();
  }
  ctx.restore();
}

function drawRpgDialog(
  ctx: CanvasRenderingContext2D,
  bounds: BoxBounds,
  style: DialogBoxStyle
): void {
  const fillRgba = hexToRgba(style.fillColor, style.fillOpacity);
  const r = Math.max(0, Math.min(style.cornerRadius, bounds.width / 2, bounds.height / 2));

  ctx.save();
  traceRoundedRectWithTail(ctx, bounds, r, style.tailDirection);
  if (style.borderWidth > 0) {
    ctx.shadowColor = 'rgba(15, 23, 42, 0.45)';
    ctx.shadowOffsetX = 6;
    ctx.shadowOffsetY = 6;
  }
  ctx.fillStyle = fillRgba;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  if (style.borderWidth > 0) {
    ctx.strokeStyle = style.borderColor;
    ctx.lineWidth = style.borderWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Inner RPG decorative frame
  const inset = Math.max(8, style.borderWidth + 5);
  if (bounds.width > inset * 2 + 24 && bounds.height > inset * 2 + 24) {
    ctx.beginPath();
    ctx.roundRect(
      bounds.left + inset,
      bounds.top + inset,
      bounds.width - inset * 2,
      bounds.height - inset * 2,
      Math.max(4, r - inset * 0.6)
    );
    ctx.strokeStyle = hexToRgba(style.borderColor, 0.45);
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Cute RPG "continue" indicator triangle in bottom-right
  const triX = bounds.right - Math.max(22, inset + 12);
  const triY = bounds.bottom - Math.max(18, inset + 8);
  ctx.beginPath();
  ctx.moveTo(triX - 7, triY - 4);
  ctx.lineTo(triX + 7, triY - 4);
  ctx.lineTo(triX, triY + 5);
  ctx.closePath();
  ctx.fillStyle = style.borderColor;
  ctx.fill();

  // Optional Speaker Name Tag perched on top-left
  const label = style.speakerName.trim();
  if (style.showSpeakerTag && label.length > 0) {
    ctx.font = '800 18px "Fredoka", "Baloo 2", sans-serif';
    const textW = ctx.measureText(label).width;
    const tagW = Math.min(bounds.width - 28, Math.max(88, textW + 28));
    const tagH = 34;
    const tagX = bounds.left + Math.min(24, bounds.width * 0.12);
    const tagY = bounds.top - tagH * 0.68;

    ctx.beginPath();
    ctx.roundRect(tagX, tagY, tagW, tagH, 12);
    ctx.fillStyle = style.borderColor === '#3B1F16' ? '#FFD23F' : style.borderColor;
    ctx.fill();
    ctx.strokeStyle = '#3B1F16';
    ctx.lineWidth = Math.max(2.5, Math.min(4, style.borderWidth * 0.65));
    ctx.stroke();

    ctx.fillStyle = '#3B1F16';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, tagX + tagW / 2, tagY + tagH / 2 + 1, tagW - 14);
  }
  ctx.restore();
}

function drawDialogBox(
  ctx: CanvasRenderingContext2D,
  geom: DialogBoxGeometry,
  style: DialogBoxStyle,
  customBoxImage: HTMLImageElement | null,
  showOverlayGuides: boolean
): void {
  if (style.mode === 'none') return;

  const bounds = getBoxBounds(geom);

  // Custom uploaded box frame image
  if (style.mode === 'custom' && style.useCustomImage) {
    if (customBoxImage) {
      const rect = computeCustomImageDrawRect(
        bounds,
        customBoxImage.naturalWidth || customBoxImage.width,
        customBoxImage.naturalHeight || customBoxImage.height,
        style.customImageFit
      );
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, style.fillOpacity));
      ctx.drawImage(customBoxImage, rect.x, rect.y, rect.width, rect.height);
      ctx.restore();
      return;
    }

    // No image uploaded yet — show a gentle placeholder only on live preview, never in export
    if (showOverlayGuides) {
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = '#FF5470';
      ctx.lineWidth = 3;
      ctx.fillStyle = 'rgba(255, 240, 246, 0.55)';
      ctx.beginPath();
      ctx.roundRect(bounds.left, bounds.top, bounds.width, bounds.height, 18);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    return;
  }

  // Speech Bubble mode
  if (style.mode === 'speech') {
    ctx.save();
    traceRoundedRectWithTail(ctx, bounds, style.cornerRadius, style.tailDirection);
    if (style.borderWidth > 0) {
      ctx.shadowColor = style.borderColor;
      ctx.shadowOffsetX = 6;
      ctx.shadowOffsetY = 6;
    }
    ctx.fillStyle = hexToRgba(style.fillColor, style.fillOpacity);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (style.borderWidth > 0) {
      ctx.strokeStyle = style.borderColor;
      ctx.lineWidth = style.borderWidth;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Custom Styled Dialog Box presets
  switch (style.preset) {
    case 'thought-cloud':
      drawThoughtCloud(ctx, bounds, style);
      return;
    case 'shout-burst':
      drawShoutBurst(ctx, bounds, style);
      return;
    case 'rpg-dialog':
      drawRpgDialog(ctx, bounds, style);
      return;
    case 'comic-box':
    case 'rounded-dialog':
    default: {
      ctx.save();
      traceRoundedRectWithTail(ctx, bounds, style.cornerRadius, style.tailDirection);
      if (style.borderWidth > 0) {
        ctx.shadowColor = style.borderColor;
        ctx.shadowOffsetX = 6;
        ctx.shadowOffsetY = 6;
      }
      ctx.fillStyle = hexToRgba(style.fillColor, style.fillOpacity);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      if (style.borderWidth > 0) {
        ctx.strokeStyle = style.borderColor;
        ctx.lineWidth = style.borderWidth;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

function drawStyledText(
  ctx: CanvasRenderingContext2D,
  textStyle: TextStyleConfig,
  centerX: number,
  centerY: number
): void {
  const {
    text,
    fontFamily,
    fontSize,
    curveRadius,
    letterSpacing,
    lineHeight,
    fill1,
    fill2,
    useGradient,
    stroke1Color,
    stroke1W,
    stroke2Color,
    stroke2W,
    shadowOffset,
  } = textStyle;

  ctx.save();
  ctx.font = `800 ${fontSize}px "${fontFamily}", Fredoka, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  const makeFillStyle = (yTop: number, yBot: number) => {
    if (!useGradient) return fill1;
    const g = ctx.createLinearGradient(0, yTop, 0, yBot);
    g.addColorStop(0, fill1);
    g.addColorStop(1, fill2);
    return g;
  };

  const drawStyledChar = (str: string, x: number, y: number) => {
    if (shadowOffset > 0) {
      ctx.fillStyle = '#3B1F16';
      ctx.fillText(str, x + shadowOffset, y + shadowOffset);
    }
    if (stroke2W > 0) {
      ctx.strokeStyle = stroke2Color;
      ctx.lineWidth = stroke1W + stroke2W * 2;
      ctx.strokeText(str, x, y);
    }
    if (stroke1W > 0) {
      ctx.strokeStyle = stroke1Color;
      ctx.lineWidth = stroke1W;
      ctx.strokeText(str, x, y);
    }
    ctx.fillStyle = makeFillStyle(y - fontSize / 2, y + fontSize / 2);
    ctx.fillText(str, x, y);
  };

  const lines = (text || 'Oink!').split('\n');
  if (Math.abs(curveRadius) < 4) {
    lines.forEach((line, li) => {
      const y = centerY + (li - (lines.length - 1) / 2) * fontSize * lineHeight;
      if (letterSpacing === 0) {
        drawStyledChar(line, centerX, y);
      } else {
        const chars = Array.from(line);
        const widths = chars.map((ch) => ctx.measureText(ch).width + letterSpacing);
        const totalW = widths.reduce((a, b) => a + b, 0) - (chars.length > 0 ? letterSpacing : 0);
        let curX = centerX - totalW / 2;
        chars.forEach((ch, ci) => {
          const cw = widths[ci] - letterSpacing;
          drawStyledChar(ch, curX + cw / 2, y);
          curX += widths[ci];
        });
      }
    });
  } else {
    const flat = lines.join(' ');
    const chars = Array.from(flat);
    const R = (1400 / Math.max(8, Math.abs(curveRadius))) * 12;
    const sign = curveRadius > 0 ? 1 : -1;
    const widths = chars.map((ch) => ctx.measureText(ch).width + letterSpacing);
    const totalArc = widths.reduce((a, b) => a + b, 0);
    let angle = -(totalArc / R) / 2;

    chars.forEach((ch, ci) => {
      const cw = widths[ci];
      const charAngle = angle + cw / 2 / R;
      ctx.save();
      ctx.translate(centerX, centerY + sign * R);
      ctx.rotate(sign * charAngle);
      drawStyledChar(ch, 0, -sign * R);
      ctx.restore();
      angle += cw / R;
    });
  }

  ctx.restore();
}

function drawInteractiveGuides(
  ctx: CanvasRenderingContext2D,
  geom: DialogBoxGeometry,
  mode: DialogBoxStyle['mode'],
  textMetrics: TextMetricsBox,
  options: OverlayGuideOptions
): void {
  const hovered = options.hoveredTarget;
  const active = options.activeTarget;

  // Highlight text frame when hovering or actively dragging text
  const textHighlight = active?.kind === 'text' || hovered?.kind === 'text';
  if (textHighlight) {
    const tb = getTextBounds(geom, textMetrics);
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = active?.kind === 'text' ? '#FF5470' : '#38BDF8';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(tb.left - 6, tb.top - 6, tb.width + 12, tb.height + 12);
    ctx.restore();
  }

  if (mode === 'none') return;

  const bounds = getBoxBounds(geom);
  const handles = getHandlePositions(geom);

  ctx.save();
  // Subtle dashed selection rectangle around the independent box dimensions
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle =
    active?.kind === 'box' || active?.kind === 'handle'
      ? '#FF5470'
      : 'rgba(255, 84, 112, 0.72)';
  ctx.lineWidth = 2;
  ctx.strokeRect(bounds.left, bounds.top, bounds.width, bounds.height);
  ctx.setLineDash([]);

  // Draw all 8 resize handles (4 corners + 4 edges)
  for (const h of ALL_RESIZE_HANDLES) {
    const pt = handles[h];
    const isCorner = h.length === 2;
    const isActive = active?.kind === 'handle' && active.handle === h;
    const isHovered = hovered?.kind === 'handle' && hovered.handle === h;
    const radius = isCorner ? 7.5 : 6;

    ctx.beginPath();
    if (isCorner) {
      ctx.roundRect(pt.x - radius, pt.y - radius, radius * 2, radius * 2, 4);
    } else {
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
    }
    ctx.fillStyle = isActive ? '#FF5470' : isHovered ? '#FFD23F' : '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#3B1F16';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  ctx.restore();
}

export function renderTextOverlayCanvas(
  ctx: CanvasRenderingContext2D,
  params: OverlayRenderParams,
  guides: OverlayGuideOptions = { showOverlayGuides: false }
): TextMetricsBox {
  const {
    canvasWidth: w,
    canvasHeight: h,
    bgCanvas,
    transparentBg,
    textStyle,
    boxGeometry,
    boxStyle,
    customBoxImage,
  } = params;

  ctx.clearRect(0, 0, w, h);

  if (bgCanvas) {
    ctx.drawImage(bgCanvas, 0, 0, w, h);
  } else if (!transparentBg) {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#FFF0F6');
    bg.addColorStop(1, '#FFF9F2');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  }

  const textMetrics = measureStyledText(ctx, textStyle);

  drawDialogBox(ctx, boxGeometry, boxStyle, customBoxImage, guides.showOverlayGuides);

  const textPos = getTextPosition(boxGeometry);
  drawStyledText(ctx, textStyle, textPos.x, textPos.y);

  if (guides.showOverlayGuides) {
    drawInteractiveGuides(ctx, boxGeometry, boxStyle.mode, textMetrics, guides);
  }

  return textMetrics;
}
