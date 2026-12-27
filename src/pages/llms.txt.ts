import type { APIRoute } from 'astro';
import { TOOLS } from '@/data/tools';
import { absoluteUrl } from '@/lib/paths';

export const GET: APIRoute = () => {
  const lines = [
    '# PigTure Perfect',
    '',
    `> PigTure Perfect (a project by the Frolicking Piggy team) is a free, beginner-friendly, 100% private browser photo editor and ${TOOLS.length}-tool creative studio. Every edit runs locally on your own device — your pics never leave your browser, with zero uploads, zero sign-ups, and zero watermarks.`,
    '',
    '## Privacy & Capabilities',
    '- 100% private on your device: all tools run locally in your browser via HTML5 Canvas, TypeScript, and WebAssembly with zero server uploads.',
    '- Free forever: no login, no subscription, no file limits, and no watermarks added to your saved pictures.',
    '- Everyday tasks answered in seconds: remove photo backgrounds free without uploading, blur faces or add pig stickers, inspect & losslessly wipe hidden EXIF/GPS/XMP/IPTC metadata, flatten & clean crooked whiteboards or receipts into multi-page PDFs, format passport/visa/exam photos & signatures with exact DPI & KB limits, audit & auto-fix Amazon/Etsy/Shopify/Walmart product photos to pure #FFFFFF & 85% fill, shrink photos to exact KB sizes for Discord/email/forms, convert PNG/JPG/WebP/GIF/PDF/PSD/TIFF/SVG/ICO, clean & optimize SVG files into React JSX or CSS data URIs, generate responsive `srcset` & BlurHash web image packs, test & repair seamless repeating textures, prepare Kohya/SDXL/Flux LoRA datasets with aspect buckets & paired `.txt` captions, erase photobombers & watermarks, fix tilted photos, add curved meme text & movie `.cube` filters, split 3×3 Instagram grids, and make looping GIFs or WebM slideshow videos.',
    '- Under the hood: lossless binary JPEG/PNG/WebP EXIF/GPS/XMP/IPTC chunk scrubber with IEEE CRC-32 & post-scrub verification, whiteboard illumination-division & integral-image Bradley adaptive thresholding document scanner with 3× zoom loupe, Lanczos-3 & Catmull-Rom Bicubic resampling, JFIF APP0 DPI byte-patching & range-aware [minKB, maxKB] optimization, border-seeded BFS pure-white compliance & Off-White Defect Heatmap, 3×3 projective homography deskewing, Telea Fast Marching & Patch Exemplar inpainting, toroidal seam analysis & Hermite cross-fade/lighting equalization, Kohya/SDXL aspect-ratio bucketing & 64-bit dHash duplicate detection, UPNG PNG quantization + target-KB binary search, browser-safe SVGO SVG optimization + XSS scrubbing, spec-compliant Wolt BlurHash & LQIP encoding, MediaPipe BlazeFace local face detection, local AI cutout, ag-psd layered PSD export, UTIF TIFF, jsPDF multi-page PDF, gifenc GIF, MediaRecorder WebM video, and opentype.js font inspection.',
    '',
    '## Pages & Tools',
    `- [Home Hub](${absoluteUrl('')}): Quick drag-and-drop photo launcher and friendly directory of all ${TOOLS.length} free private image tools.`,
    ...TOOLS.map(
      (t) => `- [${t.name}](${absoluteUrl(`${t.slug}/`)}): ${t.quickAnswer}`
    ),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
