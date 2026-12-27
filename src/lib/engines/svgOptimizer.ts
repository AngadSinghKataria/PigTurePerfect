import { optimize, type Config, type PluginConfig } from 'svgo/browser';

export interface SvgOptimizeOptions {
  stripMetadata: boolean;
  removeHiddenLayers: boolean;
  floatPrecision: number;
  removeUnusedDefs: boolean;
  collapseGroups: boolean;
  minifyColors: boolean;
  keepViewBox: boolean;
  sanitizeSecurity: boolean;
  multipass: boolean;
}

export const DEFAULT_SVG_OPTIMIZE_OPTIONS: SvgOptimizeOptions = {
  stripMetadata: true,
  removeHiddenLayers: true,
  floatPrecision: 2,
  removeUnusedDefs: true,
  collapseGroups: true,
  minifyColors: true,
  keepViewBox: true,
  sanitizeSecurity: true,
  multipass: true,
};

export interface SecuritySanitizeDetails {
  scripts: number;
  eventHandlers: number;
  javascriptUris: number;
}

export interface SecuritySanitizeResult {
  svg: string;
  threatsRemoved: number;
  details: SecuritySanitizeDetails;
}

export interface SvgStats {
  bytes: number;
  elements: number;
  paths: number;
  shapes: number;
  pathCommands: number;
  comments: number;
  hasViewBox: boolean;
  viewBox: string | null;
  width: string | null;
  height: string | null;
}

export interface SvgOptimizeResult {
  inputSvg: string;
  sanitizedInputSvg: string;
  outputSvg: string;
  beforeStats: SvgStats;
  afterStats: SvgStats;
  bytesSaved: number;
  percentSaved: number;
  threatsRemoved: number;
  securityDetails: SecuritySanitizeDetails;
  gzipBeforeBytes?: number;
  gzipAfterBytes?: number;
  gzipPercentSaved?: number;
}

const textEncoder = new TextEncoder();

export function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength;
}

export async function estimateGzipBytes(text: string): Promise<number> {
  const raw = textEncoder.encode(text);
  if (raw.byteLength === 0) return 0;

  if (typeof CompressionStream !== 'undefined') {
    try {
      const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'));
      const buf = await new Response(stream).arrayBuffer();
      return buf.byteLength;
    } catch {
      // Fall through to deterministic heuristic
    }
  }

  // Deterministic fallback heuristic when CompressionStream is unavailable
  const uniqueTokens = new Set(text.match(/[a-zA-Z0-9.#-]+/g) || []).size;
  const ratio = Math.min(0.85, Math.max(0.28, (uniqueTokens * 4.5) / Math.max(1, raw.byteLength)));
  return Math.max(20, Math.round(raw.byteLength * ratio + 18));
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);?/g, (_, hex) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#([0-9]+);?/g, (_, dec) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n');
}

function isDangerousUri(rawValue: string): boolean {
  const decoded = decodeHtmlEntities(rawValue);
  // Strip ASCII control characters and whitespace before scheme inspection
  const normalized = decoded.replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase();
  return (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/html')
  );
}

/**
 * Pre-pass security sanitizer that strips `<script>` elements, `on*` inline
 * event handler attributes, and `javascript:` / `vbscript:` / `data:text/html` URIs.
 */
export function sanitizeSvgSecurity(svg: string): SecuritySanitizeResult {
  let scripts = 0;
  let eventHandlers = 0;
  let javascriptUris = 0;

  // 1. Remove <script>...</script> and self-closing <script ... />
  let cleaned = svg.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, () => {
    scripts += 1;
    return '';
  });
  cleaned = cleaned.replace(/<script\b[^>]*\/\s*>/gi, () => {
    scripts += 1;
    return '';
  });

  // 2. Inspect every opening/self-closing tag for on* handlers and dangerous URIs
  cleaned = cleaned.replace(/<([a-zA-Z][\w:-]*)(\s[^>]*?)?(\/?)>/g, (full, tagName, attrs, selfClose) => {
    if (!attrs) return full;

    let nextAttrs = attrs;

    // Strip on* event handler attributes (quoted or unquoted)
    nextAttrs = nextAttrs.replace(
      /\s+on[a-zA-Z][\w-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi,
      () => {
        eventHandlers += 1;
        return '';
      }
    );

    // Strip dangerous URI attributes (href, xlink:href, src, action, formaction)
    nextAttrs = nextAttrs.replace(
      /\s+((?:xlink:)?href|src|action|formaction)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi,
      (attrMatch, _attrName, dq, sq, uq) => {
        const val = dq ?? sq ?? uq ?? '';
        if (isDangerousUri(val)) {
          javascriptUris += 1;
          return '';
        }
        return attrMatch;
      }
    );

    // Strip javascript: inside style="...url(javascript:...)..."
    nextAttrs = nextAttrs.replace(
      /\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
      (styleMatch, dq, sq) => {
        const val = dq ?? sq ?? '';
        if (/url\s*\(\s*['"]?\s*javascript:/i.test(decodeHtmlEntities(val))) {
          javascriptUris += 1;
          return '';
        }
        return styleMatch;
      }
    );

    return `<${tagName}${nextAttrs}${selfClose}>`;
  });

  const threatsRemoved = scripts + eventHandlers + javascriptUris;
  return {
    svg: cleaned,
    threatsRemoved,
    details: { scripts, eventHandlers, javascriptUris },
  };
}

/**
 * Counts elements, paths, shapes, path commands, comments, and dimensions in an SVG string.
 */
export function analyzeSvg(svg: string): SvgStats {
  const bytes = utf8ByteLength(svg);
  const comments = (svg.match(/<!--[\s\S]*?-->/g) || []).length;

  // Remove comments & CDATA before counting tags
  const withoutComments = svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');

  const tagMatches = withoutComments.match(/<([a-zA-Z][\w:-]*)(?=[\s/>])/g) || [];
  const elements = tagMatches.length;

  let paths = 0;
  let shapes = 0;
  const shapeTags = new Set(['circle', 'rect', 'ellipse', 'line', 'polygon', 'polyline']);

  for (const m of tagMatches) {
    const tag = m.slice(1).toLowerCase();
    if (tag === 'path') paths += 1;
    else if (shapeTags.has(tag)) shapes += 1;
  }

  let pathCommands = 0;
  const dAttrRegex = /\bd\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let dMatch: RegExpExecArray | null;
  while ((dMatch = dAttrRegex.exec(withoutComments)) !== null) {
    const dVal = dMatch[1] ?? dMatch[2] ?? '';
    const cmds = dVal.match(/[MmLlHhVvCcSsQqTtAaZz]/g);
    if (cmds) pathCommands += cmds.length;
  }

  const svgOpenMatch = withoutComments.match(/<svg\b[^>]*>/i);
  const svgTag = svgOpenMatch ? svgOpenMatch[0] : '';
  const viewBoxMatch = svgTag.match(/\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const widthMatch = svgTag.match(/\bwidth\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const heightMatch = svgTag.match(/\bheight\s*=\s*(?:"([^"]*)"|'([^']*)')/i);

  const viewBox = viewBoxMatch ? (viewBoxMatch[1] ?? viewBoxMatch[2] ?? null) : null;

  return {
    bytes,
    elements,
    paths,
    shapes,
    pathCommands,
    comments,
    hasViewBox: Boolean(viewBox && viewBox.trim().length > 0),
    viewBox,
    width: widthMatch ? (widthMatch[1] ?? widthMatch[2] ?? null) : null,
    height: heightMatch ? (heightMatch[1] ?? heightMatch[2] ?? null) : null,
  };
}

function buildSvgoConfig(opts: SvgOptimizeOptions): Config {
  const precision = Math.max(0, Math.min(4, Math.round(opts.floatPrecision)));
  const overrides: Record<string, false | Record<string, unknown>> = {};

  if (!opts.stripMetadata) {
    overrides.removeDoctype = false;
    overrides.removeXMLProcInst = false;
    overrides.removeComments = false;
    overrides.removeMetadata = false;
    overrides.removeEditorsNSData = false;
    overrides.removeUnusedNS = false;
    overrides.removeDesc = false;
  }

  if (!opts.removeHiddenLayers) {
    overrides.removeHiddenElems = false;
    overrides.removeEmptyContainers = false;
    overrides.removeEmptyText = false;
    overrides.removeEmptyAttrs = false;
  }

  if (!opts.removeUnusedDefs) {
    overrides.removeUselessDefs = false;
    overrides.cleanupIds = false;
  }

  if (!opts.collapseGroups) {
    overrides.collapseGroups = false;
    overrides.moveElemsAttrsToGroup = false;
    overrides.moveGroupAttrsToElems = false;
    overrides.mergePaths = false;
  }

  if (!opts.minifyColors) {
    overrides.convertColors = false;
  }

  overrides.cleanupNumericValues = { floatPrecision: precision };
  overrides.convertPathData = { floatPrecision: precision };
  overrides.convertTransform = { floatPrecision: precision };

  const plugins: PluginConfig[] = [
    {
      name: 'preset-default',
      params: {
        overrides,
      },
    } as PluginConfig,
  ];

  if (!opts.keepViewBox) {
    plugins.push('removeViewBox');
  }

  if (opts.sanitizeSecurity) {
    plugins.push('removeScripts');
  }

  return {
    multipass: opts.multipass,
    floatPrecision: precision,
    plugins,
  };
}

/**
 * Optimizes an SVG string synchronously using SVGO browser build + pre-pass security sanitizer.
 */
export function optimizeSvg(
  input: string,
  partialOptions: Partial<SvgOptimizeOptions> = {}
): SvgOptimizeResult {
  const trimmed = input.trim();
  if (!trimmed || !/<svg[\s>]/i.test(trimmed)) {
    throw new Error('That does not look like a valid SVG file (missing an <svg> tag).');
  }

  const opts: SvgOptimizeOptions = {
    ...DEFAULT_SVG_OPTIMIZE_OPTIONS,
    ...partialOptions,
  };

  const beforeStats = analyzeSvg(input);

  const security = opts.sanitizeSecurity
    ? sanitizeSvgSecurity(input)
    : {
        svg: input,
        threatsRemoved: 0,
        details: { scripts: 0, eventHandlers: 0, javascriptUris: 0 },
      };

  const config = buildSvgoConfig(opts);
  const svgoResult = optimize(security.svg, config);
  const outputSvg = svgoResult.data;
  const afterStats = analyzeSvg(outputSvg);

  const bytesSaved = beforeStats.bytes - afterStats.bytes;
  const percentSaved =
    beforeStats.bytes > 0 ? Math.round((bytesSaved / beforeStats.bytes) * 1000) / 10 : 0;

  return {
    inputSvg: input,
    sanitizedInputSvg: security.svg,
    outputSvg,
    beforeStats,
    afterStats,
    bytesSaved,
    percentSaved,
    threatsRemoved: security.threatsRemoved,
    securityDetails: security.details,
  };
}

/**
 * Optimizes an SVG and also measures exact gzip sizes before and after.
 */
export async function optimizeSvgWithGzip(
  input: string,
  partialOptions: Partial<SvgOptimizeOptions> = {}
): Promise<SvgOptimizeResult> {
  const result = optimizeSvg(input, partialOptions);
  const [gzipBeforeBytes, gzipAfterBytes] = await Promise.all([
    estimateGzipBytes(input),
    estimateGzipBytes(result.outputSvg),
  ]);
  const gzipPercentSaved =
    gzipBeforeBytes > 0
      ? Math.round(((gzipBeforeBytes - gzipAfterBytes) / gzipBeforeBytes) * 1000) / 10
      : 0;

  return {
    ...result,
    gzipBeforeBytes,
    gzipAfterBytes,
    gzipPercentSaved,
  };
}

/**
 * Injects a crisp wireframe CSS overlay into an SVG so users can inspect path outlines and shape complexity.
 */
export function buildWireframeSvg(svg: string): string {
  const safe = sanitizeSvgSecurity(svg).svg;
  const wireframeStyle =
    `<style data-pigture-wireframe="1">` +
    `path,circle,rect,ellipse,line,polygon,polyline{` +
    `fill:rgba(56,189,248,0.12)!important;` +
    `stroke:#FF5470!important;` +
    `stroke-width:1.6px!important;` +
    `vector-effect:non-scaling-stroke!important;` +
    `opacity:1!important;` +
    `}` +
    `text,tspan{fill:#3B1F16!important;stroke:none!important;}` +
    `</style>`;

  return safe.replace(/<svg\b[^>]*>/i, (match) => `${match}${wireframeStyle}`);
}

const EXACT_JSX_ATTR_MAP: Record<string, string> = {
  class: 'className',
  for: 'htmlFor',
  tabindex: 'tabIndex',
  'xmlns:xlink': 'xmlnsXlink',
  'xlink:href': 'xlinkHref',
  'xlink:title': 'xlinkTitle',
  'xlink:role': 'xlinkRole',
  'xlink:arcrole': 'xlinkArcrole',
  'xlink:show': 'xlinkShow',
  'xlink:actuate': 'xlinkActuate',
  'xml:space': 'xmlSpace',
  'xml:lang': 'xmlLang',
  'xml:base': 'xmlBase',
};

function cssPropToCamel(prop: string): string {
  const cleaned = prop.trim();
  if (cleaned.startsWith('--')) return cleaned;
  return cleaned.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function inlineStyleToJsxObject(styleText: string): string {
  const entries: string[] = [];
  for (const part of styleText.split(';')) {
    const colonIdx = part.indexOf(':');
    if (colonIdx === -1) continue;
    const rawKey = part.slice(0, colonIdx).trim();
    const rawVal = part.slice(colonIdx + 1).trim();
    if (!rawKey || !rawVal) continue;
    const camelKey = cssPropToCamel(rawKey);
    const keyOut = camelKey.startsWith('--') ? JSON.stringify(camelKey) : camelKey;
    entries.push(`${keyOut}: ${JSON.stringify(rawVal)}`);
  }
  return `{{ ${entries.join(', ')} }}`;
}

function convertAttrNameToJsx(name: string): string {
  const lower = name.toLowerCase();
  if (EXACT_JSX_ATTR_MAP[lower]) return EXACT_JSX_ATTR_MAP[lower];
  if (lower.startsWith('data-') || lower.startsWith('aria-')) return name;
  // Convert remaining colon or hyphenated SVG attributes to camelCase
  return name.replace(/[-:]([a-zA-Z])/g, (_, ch: string) => ch.toUpperCase());
}

/**
 * Converts an SVG string into a ready-to-paste React TSX/JSX component.
 */
export function svgToReactJsx(svg: string, componentName = 'SvgIcon'): string {
  const safeName =
    componentName
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join('') || 'SvgIcon';
  const validName = /^[A-Za-z_]/.test(safeName) ? safeName : `Icon${safeName}`;

  let jsx = svg
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

  // Transform attributes inside opening tags
  jsx = jsx.replace(/<([a-zA-Z][\w:-]*)(\s[^>]*?)?(\/?)>/g, (full, tagName, attrs, selfClose) => {
    if (!attrs) return full;

    const convertedAttrs = attrs.replace(
      /\s+([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
      (_m, attrName: string, dq: string | undefined, sq: string | undefined) => {
        const val = dq ?? sq ?? '';
        if (attrName.toLowerCase() === 'style') {
          return ` style=${inlineStyleToJsxObject(val)}`;
        }
        const jsxName = convertAttrNameToJsx(attrName);
        return ` ${jsxName}=${JSON.stringify(val)}`;
      }
    );

    return `<${tagName}${convertedAttrs}${selfClose}>`;
  });

  // Add {...props} on root <svg>
  jsx = jsx.replace(/<svg\b([^>]*)>/i, '<svg$1 {...props}>');

  return `import type { SVGProps } from 'react';\n\nexport function ${validName}(props: SVGProps<SVGSVGElement>) {\n  return (\n    ${jsx}\n  );\n}\n`;
}

/**
 * Encodes an SVG string into a compact, cross-browser CSS `data:image/svg+xml` URI.
 */
export function svgToCssDataUri(svg: string): string {
  let prepared = svg
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!/\bxmlns\s*=/.test(prepared)) {
    prepared = prepared.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  // Use single quotes so double quotes don't need %22 escaping in CSS url("...")
  const singleQuoted = prepared.replace(/"/g, "'");
  const encoded = singleQuoted
    .replace(/%/g, '%25')
    .replace(/#/g, '%23')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
    .replace(/\{/g, '%7B')
    .replace(/\}/g, '%7D')
    .replace(/\s+/g, ' ');

  return `data:image/svg+xml,${encoded}`;
}

export function svgToCssBackgroundSnippet(svg: string): string {
  const uri = svgToCssDataUri(svg);
  return `.icon {\n  background-image: url("${uri}");\n  background-repeat: no-repeat;\n  background-size: contain;\n}`;
}

/**
 * Realistic bloated sample SVG (with XML prolog, Inkscape/Illustrator metadata,
 * comments, unused defs, hidden layers, nested groups, and 8-decimal coordinates)
 * so users can immediately see dramatic visual & byte savings in 1 click.
 */
export const BLOATED_SAMPLE_SVG = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with PigVector Pro 9.4 (Exported from Untitled_Badge_FINAL_v7.ai) -->
<!-- TODO: remember to clean up unused gradients and hidden guide layers before shipping! -->
<svg
  xmlns="http://www.w3.org/2000/svg"
  xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
  xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  width="280"
  height="280"
  viewBox="0 0 280 280"
  version="1.1"
  id="pigture-vector-badge-root"
  inkscape:version="1.3.2 (091e20e, 2023-11-25)"
  sodipodi:docname="piggy-sticker-bloated.svg"
>
  <metadata id="editor-metadata-001">
    <dc:title>PigTure Perfect Vector Badge</dc:title>
    <dc:creator>Frolicking Piggy Design Studio</dc:creator>
    <dc:description>Exported directly from vector editor with full history and guides</dc:description>
  </metadata>
  <desc id="desc-001">A cheerful cartoon piggy sticker badge with stars and sparkles</desc>

  <defs id="defs-bloated">
    <!-- Active background gradient -->
    <linearGradient id="badgeBgGrad" x1="0.00000000" y1="0.00000000" x2="280.00000000" y2="280.00000000" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="rgb(255, 240, 246)" stop-opacity="1.00000000" />
      <stop offset="100%" stop-color="rgb(255, 228, 240)" stop-opacity="1.00000000" />
    </linearGradient>

    <!-- Unused leftover gradients from earlier drafts -->
    <linearGradient id="unusedDraftGrad1" x1="0" y1="0" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#112233" />
      <stop offset="50%" stop-color="#445566" />
      <stop offset="100%" stop-color="#778899" />
    </linearGradient>
    <radialGradient id="unusedDraftGlow2" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ff00ff" stop-opacity="0.8" />
      <stop offset="100%" stop-color="#00ffff" stop-opacity="0.0" />
    </radialGradient>
    <filter id="unusedBlurFilter3">
      <feGaussianBlur stdDeviation="12.456789" />
    </filter>
    <clipPath id="unusedClipPath4">
      <rect x="0.000000" y="0.000000" width="280.000000" height="280.000000" />
    </clipPath>
  </defs>

  <!-- Hidden editor alignment guides that waste bytes -->
  <g id="layer-hidden-guides" display="none" inkscape:label="Hidden Guides">
    <line x1="140.000000" y1="0.000000" x2="140.000000" y2="280.000000" stroke="#00FFFF" stroke-width="1.000000" />
    <line x1="0.000000" y1="140.000000" x2="280.000000" y2="140.000000" stroke="#00FFFF" stroke-width="1.000000" />
    <rect x="20.000000" y="20.000000" width="240.000000" height="240.000000" fill="none" stroke="#FF00FF" />
    <circle cx="140.000000" cy="140.000000" r="110.000000" fill="none" stroke="#00FF00" />
  </g>

  <!-- Empty leftover layer -->
  <g id="layer-empty-notes" inkscape:label="Empty Notes"></g>

  <!-- Redundantly nested wrapper groups -->
  <g id="wrapper-outer-1" opacity="1.000000">
    <g id="wrapper-inner-2" transform="translate(0.000000, 0.000000)">
      <g id="badge-backdrop-group">
        <circle
          id="badge-ring"
          cx="140.00000000"
          cy="140.00000000"
          r="122.50000000"
          fill="url(#badgeBgGrad)"
          stroke="rgb(59, 31, 22)"
          stroke-width="6.00000000"
        />
        <circle
          id="badge-dashed-ring"
          cx="140.00000000"
          cy="140.00000000"
          r="109.25000000"
          fill="none"
          stroke="rgb(255, 133, 179)"
          stroke-width="3.50000000"
          stroke-dasharray="10.000000 8.000000"
        />
      </g>

      <!-- Sparkle stars -->
      <g id="sparkles-layer">
        <path
          id="star-left"
          d="M 48.12345678 62.98765432 L 53.45678912 75.11111111 L 66.00000000 80.22222222 L 53.45678912 85.33333333 L 48.12345678 97.88888889 L 42.77777778 85.33333333 L 30.22222222 80.22222222 L 42.77777778 75.11111111 Z"
          fill="rgb(255, 210, 63)"
          stroke="rgb(59, 31, 22)"
          stroke-width="3.00000000"
          stroke-linejoin="round"
        />
        <path
          id="star-right"
          d="M 232.65432100 54.12345600 L 236.98765400 63.45678900 L 246.32109800 67.78901200 L 236.98765400 72.12345600 L 232.65432100 81.45678900 L 228.32109800 72.12345600 L 218.98765400 67.78901200 L 228.32109800 63.45678900 Z"
          fill="rgb(56, 189, 248)"
          stroke="rgb(59, 31, 22)"
          stroke-width="3.00000000"
          stroke-linejoin="round"
        />
      </g>

      <!-- Cartoon Pig Head -->
      <g id="piggy-character">
        <!-- Ears -->
        <path
          id="ear-left"
          d="M 78.23456789 102.87654321 C 52.11111111 64.22222222 88.33333333 46.44444444 116.55555556 78.66666667 Z"
          fill="rgb(255, 133, 179)"
          stroke="rgb(59, 31, 22)"
          stroke-width="5.50000000"
          stroke-linejoin="round"
        />
        <path
          id="ear-right"
          d="M 201.76543211 102.87654321 C 227.88888889 64.22222222 191.66666667 46.44444444 163.44444444 78.66666667 Z"
          fill="rgb(255, 133, 179)"
          stroke="rgb(59, 31, 22)"
          stroke-width="5.50000000"
          stroke-linejoin="round"
        />

        <!-- Round Face -->
        <circle
          id="pig-face"
          cx="140.00000000"
          cy="144.00000000"
          r="68.00000000"
          fill="rgb(255, 184, 217)"
          stroke="rgb(59, 31, 22)"
          stroke-width="5.50000000"
        />

        <!-- Rosy Cheeks -->
        <ellipse cx="94.50000000" cy="156.25000000" rx="14.00000000" ry="9.00000000" fill="rgb(255, 84, 112)" fill-opacity="0.38000000" />
        <ellipse cx="185.50000000" cy="156.25000000" rx="14.00000000" ry="9.00000000" fill="rgb(255, 84, 112)" fill-opacity="0.38000000" />

        <!-- Eyes -->
        <circle cx="113.00000000" cy="129.00000000" r="9.00000000" fill="rgb(59, 31, 22)" />
        <circle cx="167.00000000" cy="129.00000000" r="9.00000000" fill="rgb(59, 31, 22)" />
        <circle cx="116.25000000" cy="125.75000000" r="3.25000000" fill="rgb(255, 255, 255)" />
        <circle cx="170.25000000" cy="125.75000000" r="3.25000000" fill="rgb(255, 255, 255)" />

        <!-- Snout -->
        <ellipse
          id="pig-snout"
          cx="140.00000000"
          cy="160.00000000"
          rx="31.00000000"
          ry="22.00000000"
          fill="rgb(255, 133, 179)"
          stroke="rgb(59, 31, 22)"
          stroke-width="4.50000000"
        />
        <ellipse cx="129.00000000" cy="160.00000000" rx="5.50000000" ry="8.50000000" fill="rgb(59, 31, 22)" />
        <ellipse cx="151.00000000" cy="160.00000000" rx="5.50000000" ry="8.50000000" fill="rgb(59, 31, 22)" />

        <!-- Happy Smile -->
        <path
          id="pig-smile"
          d="M 125.12345600 189.45678900 Q 140.00000000 201.23456700 154.87654400 189.45678900"
          fill="none"
          stroke="rgb(59, 31, 22)"
          stroke-width="4.50000000"
          stroke-linecap="round"
        />

        <!-- Golden Vector Pen Nib Badge -->
        <path
          id="vector-nib"
          d="M 210.12345600 182.34567800 L 236.56789000 208.78901200 L 218.23456700 238.12345600 L 188.89012300 220.45678900 Z"
          fill="rgb(255, 210, 63)"
          stroke="rgb(59, 31, 22)"
          stroke-width="4.00000000"
          stroke-linejoin="round"
        />
        <circle cx="212.50000000" cy="211.50000000" r="5.00000000" fill="rgb(59, 31, 22)" />
      </g>
    </g>
  </g>
</svg>
`;
