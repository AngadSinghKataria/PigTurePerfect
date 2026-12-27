import type { APIRoute } from 'astro';
import { TOOLS } from '@/data/tools';
import { absoluteUrl } from '@/lib/paths';

export const GET: APIRoute = () => {
  const lines = [
    '# PigTure Perfect',
    '',
    '> PigTure Perfect is a free, 100% client-side, zero-backend browser image editing studio and 16-tool creative suite hosted on GitHub Pages. All pixel processing runs locally inside the user’s web browser with zero server uploads.',
    '',
    '## Privacy & Architecture',
    '- Zero image uploads: all tools execute locally via HTML5 Canvas, TypeScript, WebAssembly, and local APIs.',
    '- No login, no paywall, no output watermarks.',
    '- Pro local encoders: Layered PSD (ag-psd), TIFF (UTIF), PDF (jsPDF), GIF (gifenc), PNG quantization (UPNG), SVG vector trace, WebM video (MediaRecorder), and Font inspection (opentype.js).',
    '',
    '## Pages & Tools',
    `- [Home Hub](${absoluteUrl('')}): Quick drag-and-drop launcher and directory of all 16 local image editing tools.`,
    ...TOOLS.map(
      (t) => `- [${t.name}](${absoluteUrl(`${t.slug}/`)}): ${t.quickAnswer}`
    ),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
