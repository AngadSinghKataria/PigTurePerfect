import { describe, it, expect } from 'vitest';
import {
  BLOATED_SAMPLE_SVG,
  analyzeSvg,
  buildWireframeSvg,
  estimateGzipBytes,
  optimizeSvg,
  optimizeSvgWithGzip,
  sanitizeSvgSecurity,
  svgToCssBackgroundSnippet,
  svgToCssDataUri,
  svgToReactJsx,
} from '@/lib/engines/svgOptimizer';

describe('SVG Optimizer Engine — Optimization & Telemetry', () => {
  it('dramatically shrinks the built-in bloated sample SVG while preserving viewBox', async () => {
    const res = await optimizeSvgWithGzip(BLOATED_SAMPLE_SVG, {
      floatPrecision: 2,
      keepViewBox: true,
    });

    expect(res.beforeStats.bytes).toBeGreaterThan(res.afterStats.bytes);
    expect(res.bytesSaved).toBeGreaterThan(1000);
    expect(res.percentSaved).toBeGreaterThan(40);
    expect(res.afterStats.hasViewBox).toBe(true);
    expect(res.afterStats.viewBox).toBe('0 0 280 280');
    expect(res.afterStats.comments).toBe(0);

    // Unused defs, metadata, and hidden guides are removed
    expect(res.outputSvg).not.toContain('unusedDraftGrad1');
    expect(res.outputSvg).not.toContain('unusedBlurFilter3');
    expect(res.outputSvg).not.toContain('layer-hidden-guides');
    expect(res.outputSvg).not.toContain('inkscape:version');
    expect(res.outputSvg).not.toContain('<metadata');

    // Gzip telemetry is populated and shrinks
    expect(res.gzipBeforeBytes).toBeDefined();
    expect(res.gzipAfterBytes).toBeDefined();
    expect(res.gzipAfterBytes!).toBeLessThan(res.gzipBeforeBytes!);
  });

  it('rounds path & shape numeric precision according to floatPrecision (0..4)', () => {
    const highPrecisionSvg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <path d="M 10.123456 20.987654 C 30.333333 5.777777 70.888888 15.222222 80.555555 90.444444 L 15.666666 85.111111 Z" fill="#ff5470" />
      </svg>
    `;
    const p0 = optimizeSvg(highPrecisionSvg, { floatPrecision: 0 });
    const p3 = optimizeSvg(highPrecisionSvg, { floatPrecision: 3 });

    expect(p0.outputSvg).not.toMatch(/\d+\.\d+/);
    expect(p3.outputSvg).toMatch(/\d+\.\d{1,3}/);
    expect(p0.afterStats.bytes).toBeLessThan(p3.afterStats.bytes);
    expect(p0.afterStats.paths).toBe(1);
    expect(p0.afterStats.pathCommands).toBeGreaterThanOrEqual(3);
  });

  it('respects keepViewBox=false when explicitly disabled', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="20" fill="#ff0000"/></svg>`;
    const kept = optimizeSvg(svg, { keepViewBox: true });
    const removed = optimizeSvg(svg, { keepViewBox: false });

    expect(kept.afterStats.hasViewBox).toBe(true);
    expect(removed.afterStats.hasViewBox).toBe(false);
  });

  it('throws a clear error on non-SVG input', () => {
    expect(() => optimizeSvg('hello world')).toThrow(/valid SVG/i);
    expect(() => optimizeSvg('')).toThrow(/valid SVG/i);
  });

  it('accurately counts elements, paths, shapes, path commands, and comments', () => {
    const stats = analyzeSvg(`
      <!-- test comment -->
      <svg viewBox="0 0 50 50">
        <rect x="0" y="0" width="50" height="50" />
        <circle cx="25" cy="25" r="10" />
        <path d="M0 0 L10 10 C15 15 20 20 25 25 Z" />
      </svg>
    `);
    expect(stats.comments).toBe(1);
    expect(stats.elements).toBe(4);
    expect(stats.paths).toBe(1);
    expect(stats.shapes).toBe(2);
    expect(stats.pathCommands).toBe(4);
    expect(stats.hasViewBox).toBe(true);
  });
});

describe('SVG Optimizer Engine — Security Sanitizer', () => {
  it('strips <script>, inline on* handlers, and javascript: URIs (including obfuscated entities)', () => {
    const malicious = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onload="alert(1)">
        <script>alert('xss')</script>
        <script src="evil.js" />
        <a href="javascript:alert(2)" onclick="stealCookies()">
          <rect x="5" y="5" width="90" height="90" fill="#ff5470" onmouseover="bad()" />
        </a>
        <a xlink:href="&#106;avascript:alert(3)">
          <circle cx="50" cy="50" r="20" fill="#ffd23f" />
        </a>
      </svg>
    `;

    const sec = sanitizeSvgSecurity(malicious);
    expect(sec.details.scripts).toBe(2);
    expect(sec.details.eventHandlers).toBe(3);
    expect(sec.details.javascriptUris).toBe(2);
    expect(sec.threatsRemoved).toBe(7);

    expect(sec.svg).not.toMatch(/<script/i);
    expect(sec.svg).not.toMatch(/\bonload=/i);
    expect(sec.svg).not.toMatch(/\bonclick=/i);
    expect(sec.svg).not.toMatch(/\bonmouseover=/i);
    expect(sec.svg).not.toMatch(/javascript:/i);

    const opt = optimizeSvg(malicious, { sanitizeSecurity: true });
    expect(opt.threatsRemoved).toBe(7);
    expect(opt.outputSvg).not.toMatch(/<script|onload|onclick|javascript:/i);
  });
});

describe('SVG Optimizer Engine — Wireframe, React JSX & CSS Data URI', () => {
  it('injects wireframe outline styles safely', () => {
    const wf = buildWireframeSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><script>bad()</script><circle cx="20" cy="20" r="10"/></svg>`
    );
    expect(wf).toContain('data-pigture-wireframe="1"');
    expect(wf).toContain('stroke:#FF5470');
    expect(wf).not.toContain('<script');
  });

  it('converts SVG attributes and inline styles to valid React JSX', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="icon-pig" viewBox="0 0 24 24"><path d="M2 2L22 22" stroke-width="2" stroke-linecap="round" fill-rule="evenodd" style="fill: #ff5470; stroke-opacity: 0.8;" data-testid="pig" /></svg>`;
    const jsx = svgToReactJsx(svg, 'my-pig-icon');

    expect(jsx).toContain('export function MyPigIcon(props: SVGProps<SVGSVGElement>)');
    expect(jsx).toContain('className="icon-pig"');
    expect(jsx).toContain('strokeWidth="2"');
    expect(jsx).toContain('strokeLinecap="round"');
    expect(jsx).toContain('fillRule="evenodd"');
    expect(jsx).toContain('data-testid="pig"');
    expect(jsx).toContain('style={{ fill: "#ff5470", strokeOpacity: "0.8" }}');
    expect(jsx).toContain('{...props}');
  });

  it('encodes SVG into a compact CSS data URI and background rule', async () => {
    const svg = `<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="#FF5470"/></svg>`;
    const uri = svgToCssDataUri(svg);
    expect(uri.startsWith('data:image/svg+xml,')).toBe(true);
    expect(uri).toContain("xmlns='http://www.w3.org/2000/svg'");
    expect(uri).toContain('%23FF5470');
    expect(uri).not.toContain('#');

    const css = svgToCssBackgroundSnippet(svg);
    expect(css).toContain('background-image: url("data:image/svg+xml,');

    const gz = await estimateGzipBytes(BLOATED_SAMPLE_SVG);
    expect(gz).toBeGreaterThan(50);
  });
});
