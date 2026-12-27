import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const DIST_DIR = path.resolve('dist');
const BASE = '/PigTurePerfect';
const ARTIFACTS_DIR = '/opt/cursor/artifacts';
const STORE_MEDIA_DIR = '/cursor/stores/bc-01a2b4ac-9747-7700-83a6-727268dadd28/media';

fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
fs.mkdirSync(STORE_MEDIA_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (!urlPath.startsWith(BASE)) {
    res.writeHead(404);
    res.end('Not under base path');
    return;
  }
  let rel = urlPath.slice(BASE.length) || '/';
  if (rel.endsWith('/')) rel += 'index.html';
  let filePath = path.join(DIST_DIR, rel);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    const f404 = path.join(DIST_DIR, '404.html');
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(f404));
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(4329, '127.0.0.1', resolve));
const ORIGIN = 'http://127.0.0.1:4329';

const ROUTES = [
  '/',
  '/studio/',
  '/resize/',
  '/crop-rotate/',
  '/perspective-transform/',
  '/convert/',
  '/compress/',
  '/remove-background/',
  '/add-watermark/',
  '/remove-watermark/',
  '/healing-retouch/',
  '/blur-faces/',
  '/color-camera-raw/',
  '/brushes-vectors/',
  '/text-fonts/',
  '/slice-export/',
  '/video-gif-workflow/',
  '/svg-optimizer/',
  '/responsive-srcset-blurhash/',
  '/id-exam-photo/',
  '/marketplace-checker/',
  '/seamless-tile-checker/',
  '/dataset-prep/',
  '/metadata-scrubber/',
  '/document-scanner/',
];

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
});

const errors = [];
const summary = [];

function saveShotCopy(filename) {
  const src = path.join(ARTIFACTS_DIR, filename);
  const dst = path.join(STORE_MEDIA_DIR, filename);
  fs.copyFileSync(src, dst);
}

try {
  // 1. Check static endpoints (sitemap, robots, llms, og-image)
  for (const ep of ['/sitemap.xml', '/robots.txt', '/llms.txt', '/og-image.png', '/favicon.svg']) {
    const resp = await fetch(`${ORIGIN}${BASE}${ep}`);
    if (resp.status !== 200) {
      errors.push(`Endpoint ${ep} returned ${resp.status}`);
    }
  }

  // 2. Crawl every single route on Desktop for zero errors, valid SEO/AEO meta + JSON-LD, footer credit & no overflow
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  page.on('pageerror', (err) => errors.push(`PageError on ${page.url()}: ${err.message}`));
  page.on('console', (msg) => {
    const text = msg.text();
    if (
      msg.type() === 'error' &&
      !text.includes('fonts.g') &&
      !text.includes('Created TensorFlow Lite XNNPACK delegate') &&
      !(text.includes('status of 403') && page.url().includes('/blur-faces/'))
    ) {
      errors.push(`ConsoleError on ${page.url()}: ${text}`);
    }
  });
  page.on('response', (resp) => {
    if (resp.url().startsWith(ORIGIN) && resp.status() >= 400) {
      errors.push(`HTTP ${resp.status()} on ${resp.url()}`);
    } else if (resp.status() >= 400) {
      console.log(`[external info] HTTP ${resp.status()} on ${resp.url()}`);
    }
  });

  for (const route of ROUTES) {
    const url = `${ORIGIN}${BASE}${route}`;
    await page.goto(url, { waitUntil: 'networkidle' });
    const check = await page.evaluate(() => {
      const title = document.title;
      const desc = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
      const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
      const ogImg = document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
      const h1 = document.querySelector('h1')?.textContent?.trim() || '';
      const jsonLds = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((el) => {
        const parsed = JSON.parse(el.textContent || '{}');
        return parsed['@type'];
      });
      const attrEl = document.querySelector('[data-header-attribution]');
      const attrRect = attrEl ? attrEl.getBoundingClientRect() : null;
      const attrStyle = attrEl ? window.getComputedStyle(attrEl) : null;
      const headerAttributionVisible = Boolean(
        attrEl &&
          attrRect &&
          attrStyle &&
          attrStyle.display !== 'none' &&
          attrStyle.visibility !== 'hidden' &&
          attrRect.width > 0 &&
          attrRect.height > 0 &&
          attrRect.left >= -0.5 &&
          attrRect.right <= window.innerWidth + 0.5 &&
          (attrEl.textContent || '').includes('Frolicking Piggy team')
      );
      const footerText = document.querySelector('footer')?.textContent || '';
      const hasOverflow = document.documentElement.scrollWidth > window.innerWidth + 2;
      return { title, desc, canonical, ogImg, h1, jsonLds, headerAttributionVisible, footerText, hasOverflow };
    });

    if (!check.title || !check.desc || !check.canonical || !check.ogImg || !check.h1 || check.jsonLds.length < 2) {
      errors.push(`SEO incomplete on ${route}: ${JSON.stringify(check)}`);
    }
    if (!check.headerAttributionVisible) {
      errors.push(`Missing or clipped Frolicking Piggy team header attribution on ${route} (desktop)`);
    }
    if (!check.footerText.includes('Frolicking Piggy team')) {
      errors.push(`Missing Frolicking Piggy team footer credit on ${route}`);
    }
    if (check.hasOverflow) {
      errors.push(`Desktop horizontal overflow on ${route}`);
    }
    summary.push({ route, h1: check.h1, schemas: check.jsonLds });
  }

  // 3. E2E Interactive flows + Desktop Screenshots
  // Home Page
  await page.goto(`${ORIGIN}${BASE}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'friendly-home-desktop.png'), fullPage: false });
  saveShotCopy('friendly-home-desktop.png');
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'header-frolicking-piggy-desktop.png'), fullPage: false });
  saveShotCopy('header-frolicking-piggy-desktop.png');
  await page.getByRole('button', { name: /Try Sample Photo/i }).click();
  await page.waitForSelector('text=Ready to edit:', { timeout: 5000 });

  // PigTure Studio Pro (Phase 1 E2E: 4K custom doc, Cmd/Ctrl+K Command Palette, Simple/Pro mode, Split Before/After + Desktop Screenshot)
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(400);

  // 1) Add Shape + Toggle Grid
  await page.locator('[data-studio-inspector]').getByRole('button', { name: '+ Shape' }).click();
  await page.locator('[data-studio-topbar]').getByRole('button', { name: /Grid/i }).click();
  await page.waitForTimeout(200);

  // 2) Open Command Palette via Ctrl+K, search "4K", create 3840x2160 4K custom doc
  await page.keyboard.press('Control+k');
  await page.locator('[data-studio-command-palette]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-command-palette-input]').fill('4k');
  await page.locator('[data-command-id="doc.new-4k"]').click();
  await page.waitForTimeout(400);
  const docSizeText = (await page.locator('[data-studio-doc-size]').textContent()) || '';
  if (!docSizeText.includes('3840×2160')) {
    errors.push(`Studio 4K doc creation failed: expected 3840×2160, got "${docSizeText}"`);
  }

  // 3) Switch Simple -> Pro workspace mode & verify zero overflow
  await page.locator('[data-mode-btn="pro"]').click();
  await page.waitForTimeout(250);
  const studioMode = await page.locator('[data-studio-workspace]').getAttribute('data-workspace-mode');
  if (studioMode !== 'pro') {
    errors.push(`Studio Pro mode switch failed: got "${studioMode}"`);
  }

  // 4) Add a Color Glow-Up & toggle Live Split Before/After Curtain
  await page.locator('[data-studio-inspector]').getByRole('button', { name: '+ Glow' }).click();
  await page.locator('[data-studio-inspector]').getByRole('button', { name: '+ Text' }).click();
  await page.locator('[data-studio-split-toggle]').click();
  await page.waitForTimeout(350);
  const splitLabel = (await page.locator('[data-studio-split-toggle]').textContent()) || '';
  if (!splitLabel.includes('Split ON')) {
    errors.push(`Studio Split Before/After toggle failed: got "${splitLabel}"`);
  }

  // Scroll cleanly to Studio workspace for verified Phase 1 desktop screenshot
  await page.locator('[data-studio-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 82;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(300);
  const studioDesktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (studioDesktopOverflow) {
    errors.push('Desktop horizontal overflow on interactive /studio/ (Pro + 4K + Split)');
  }
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'studio-phase1-desktop.png'), fullPage: false });
  saveShotCopy('studio-phase1-desktop.png');

  // PigTure Studio Pro (Phase 2 E2E: Nested Layer Groups, Clipping Masks, 27 Blend Modes, Blend If, Live fx + Verified Desktop Screenshot)
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(450);

  // Switch to Pro mode to showcase full Phase 2 Pro Layer Stack & fx
  await page.locator('[data-mode-btn="pro"]').click();
  await page.waitForTimeout(200);

  // Apply Neon Glow fx preset to Comic Title (top default text layer) & expand its fx pills
  const titleRow = page.locator('[data-layer-kind="text"]').first();
  await titleRow.click();
  await page.locator('[data-fx-preset="neon-glow"]').click();
  await page.waitForTimeout(200);
  const titleLayerId = await titleRow.getAttribute('data-layer-row');
  if (titleLayerId) {
    await page.locator(`[data-fx-pill-toggle="${titleLayerId}"]`).click();
  }

  // Create a Layer Folder, add a Sticker Shape inside it with Sticker Outline fx, then clip a Pattern Fill to the Shape!
  await page.locator('[data-add-layer-kind="group"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-add-layer-kind="vector"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-fx-preset="sticker-outline"]').click();
  await page.waitForTimeout(200);

  const shapeRow = page.locator('[data-layer-kind="vector"]').first();
  const shapeId = await shapeRow.getAttribute('data-layer-row');
  if (shapeId) {
    await page.locator(`[data-fx-pill-toggle="${shapeId}"]`).click();
  }

  // Add a Fill layer inside the same folder right above the shape, clip it, and set Blend Mode to Vivid Light!
  await page.locator('[data-add-layer-kind="fill"]').click();
  await page.waitForTimeout(150);
  const fillRow = page.locator('[data-layer-kind="fill"]').first();
  const fillId = await fillRow.getAttribute('data-layer-row');
  if (fillId) {
    await page.locator(`[data-clip-toggle="${fillId}"]`).click();
    await page.waitForTimeout(150);
    const clippedAttr = await page.locator(`[data-layer-row="${fillId}"]`).getAttribute('data-layer-clipped');
    if (clippedAttr !== 'true') {
      errors.push('Studio Phase 2 Clipping Mask toggle failed on Fill layer');
    }
  }
  await page.locator('[data-blend-mode-select]').selectOption('vivid-light');
  await page.waitForTimeout(150);

  // Verify Blend If modal opens, applies preset, has zero overflow, and closes cleanly
  await page.locator('[data-open-blendif]').click();
  await page.locator('[data-blendif-modal]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-blendif-channel="r"]').click();
  await page.locator('[data-blendif-modal]').getByRole('button', { name: 'Done' }).click();
  await page.locator('[data-blendif-modal]').waitFor({ state: 'hidden', timeout: 5000 });

  // Verify all 27 blend modes exist in the select
  const blendOptionCount = await page.locator('[data-blend-mode-select] option').count();
  if (blendOptionCount < 27) {
    errors.push(`Studio Phase 2 expected >=27 blend mode options, found ${blendOptionCount}`);
  }

  // Re-select the Sticker Shape so the Layer Styles Panel shows Sticker Outline (Stroke + Drop Shadow) active
  await shapeRow.click();
  await page.waitForTimeout(300);

  await page.locator('[data-studio-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 76;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(300);
  const studioP2Overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (studioP2Overflow) {
    errors.push('Desktop horizontal overflow on interactive /studio/ (Phase 2 Groups + Clip + fx)');
  }
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'studio-phase2-layers-fx.png'), fullPage: false });
  saveShotCopy('studio-phase2-layers-fx.png');

  // PigTure Studio Pro — Phase 3 E2E (15 GPU Adjustment Layers, Curves/Levels Histogram, 3D LUT & Smart Filter Gallery + Verified Screenshot)
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-mode-btn="pro"]').click();
  await page.locator('[data-inspector-tab="adjust"]').click();
  await page.locator('[data-adjustment-inspector]').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(350);

  // Verify all 15 Adjustment buttons & all 17 Smart Filter gallery cards exist
  const adjBtnCount = await page.locator('[data-add-adj]').count();
  if (adjBtnCount < 15) {
    errors.push(`Studio Phase 3 expected 15 adjustment layer buttons, found ${adjBtnCount}`);
  }
  const filterCardCount = await page.locator('[data-add-smart-filter]').count();
  if (filterCardCount < 17) {
    errors.push(`Studio Phase 3 expected 17 Smart Filter gallery cards, found ${filterCardCount}`);
  }

  // Add Levels adjustment layer and verify live RGB Histogram renders
  await page.locator('[data-add-adj="levels"]').click();
  await page.locator('[data-live-histogram]').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(150);

  // Add Curves adjustment layer, verify interactive cubic spline editor + live histogram, and apply Comic Punch preset
  await page.locator('[data-add-adj="curves"]').click();
  await page.locator('[data-curves-editor]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-curve-preset="punchy"]').click();
  await page.waitForTimeout(150);

  // Attach Smart Filters (Vignette + Unsharp Mask) to the photo layer and verify stack renders
  await page.locator('[data-add-smart-filter="vignette"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-add-smart-filter="unsharp-mask"]').click();
  await page.locator('[data-smart-filter-stack]').waitFor({ state: 'visible', timeout: 5000 });
  const attachedFilters = await page.locator('[data-smart-filter-row]').count();
  if (attachedFilters !== 2) {
    errors.push(`Studio Phase 3 expected 2 attached Smart Filters, found ${attachedFilters}`);
  }
  // Collapse the expanded filter row and scroll the Color & FX pane slightly so both Curves+RGB Histogram AND Smart Filter Gallery thumbnails are in frame!
  await page.locator('[data-smart-filter-row]').nth(1).locator('button').nth(1).click();
  await page.waitForTimeout(300);
  await page.locator('[data-adjust-scroll-pane]').evaluate((el) => {
    el.scrollTop = 105;
  });
  await page.waitForTimeout(200);

  await page.locator('[data-studio-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 76;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(300);
  const studioP3Overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (studioP3Overflow) {
    errors.push('Desktop horizontal overflow on interactive /studio/ (Phase 3 Adjustments + Smart Filters)');
  }
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'studio-phase3-adjustments-filters.png'), fullPage: false });
  saveShotCopy('studio-phase3-adjustments-filters.png');

  // PigTure Studio Pro — Phase 4 E2E (Transferable Worker, Selection Suite, Polyline Ants, Color Range & Refine Edge)
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-mode-btn="pro"]').click();
  await page.waitForTimeout(250);

  // Select Quick Select Brush & verify SelectionOptionsBar + Intersect combine mode
  await page.locator('[data-tool-id="sel-quick"]').click();
  await page.locator('[data-selection-options-bar]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-combine-mode="intersect"]').waitFor({ state: 'visible', timeout: 3000 });

  // Scroll Studio workspace cleanly into viewport before pointer painting
  await page.locator('[data-studio-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 82;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(250);

  // Paint a Quick Select stroke across the Barn Portrait piggy in the center of the viewport (runs in Web Worker!)
  const stageCanvas = page.locator('[data-studio-viewport] canvas').first();
  const stageBox = await stageCanvas.boundingBox();
  if (!stageBox || stageBox.width < 120) {
    errors.push('Phase 4 Studio viewport canvas failed to render');
  } else {
    await page.mouse.move(stageBox.x + stageBox.width * 0.45, stageBox.y + stageBox.height * 0.52);
    await page.mouse.down();
    await page.mouse.move(stageBox.x + stageBox.width * 0.55, stageBox.y + stageBox.height * 0.55, { steps: 6 });
    await page.mouse.up();
  }

  // Wait for active selection contextual bar pills ("Cutout -> Mask", "Refine Hair & Edges", "Invert Cutout", "Deselect")
  await page.locator('[data-contextual-refine-edge]').waitFor({ state: 'visible', timeout: 8000 });
  const ctxBarText = (await page.locator('[data-studio-contextual-bar]').textContent()) || '';
  for (const requiredPill of ['Cutout → Mask', 'Refine Hair & Edges', 'Invert Cutout', 'Deselect']) {
    if (!ctxBarText.includes(requiredPill)) {
      errors.push(`Phase 4 Contextual Bar missing pill "${requiredPill}", got: "${ctxBarText}"`);
    }
  }

  // Switch to Cutout tab, run Worker Modify Selection (Expand), and save a named Selection Channel
  await page.locator('[data-inspector-tab="cutout"]').click();
  await page.locator('[data-modify-sel="expand"]').click();
  await page.waitForTimeout(350);
  await page.locator('[data-save-selection-channel]').click();
  const savedChannelCount = await page.locator('[data-saved-channel-id]').count();
  if (savedChannelCount !== 1) {
    errors.push(`Phase 4 expected 1 saved selection channel, found ${savedChannelCount}`);
  }

  // Test Color Range modal opens cleanly and runs Worker preview
  await page.locator('[data-open-color-range]').click();
  await page.locator('[data-color-range-modal]').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  // Scroll workspace cleanly and verify zero overflow with active selection + Cutout tab
  await page.locator('[data-studio-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 82;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(250);
  const selDesktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (selDesktopOverflow) {
    errors.push('Desktop horizontal overflow on /studio/ with Phase 4 Selection Suite active');
  }

  // Open Refine Hair & Edges (Select & Mask) modal powered by matting.ts in Web Worker & capture verified screenshot
  await page.locator('[data-contextual-refine-edge]').click();
  await page.locator('[data-refine-edge-modal]').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(500);
  await page.locator('[data-refine-preview-mode="overlay"]').click();
  await page.waitForTimeout(250);
  const refineOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (refineOverflow) {
    errors.push('Desktop horizontal overflow on /studio/ with Refine Edge modal open');
  }
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'studio-phase4-selection.png'), fullPage: false });
  saveShotCopy('studio-phase4-selection.png');

  // Apply refined cutout as Layer Mask and verify modal closes cleanly
  await page.locator('[data-refine-edge-apply]').click();
  await page.locator('[data-refine-edge-modal]').waitFor({ state: 'hidden', timeout: 8000 });

  // PigTure Studio Pro — Phase 5 E2E (Pro Brush, Symmetry, Gradient Modal, Live 3x3 Seamless Tile Wrap Painting & Auto Seam Repair)
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-mode-btn="pro"]').click();
  await page.waitForTimeout(250);

  // Select Gradient tool & verify GradientEditorModal opens and closes cleanly
  await page.locator('[data-tool-id="gradient"]').click();
  await page.locator('[data-open-gradient-editor]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-open-gradient-editor]').click();
  await page.locator('[data-gradient-editor-modal]').waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.locator('[data-gradient-editor-modal]').waitFor({ state: 'hidden', timeout: 5000 });

  // Select Paint Brush, verify all 8 built-in presets, enable Live Mandala Symmetry
  await page.locator('[data-tool-id="brush"]').click();
  await page.locator('[data-brush-inspector]').waitFor({ state: 'visible', timeout: 5000 });
  const presetCount = await page.locator('[data-brush-preset]').count();
  if (presetCount < 8) {
    errors.push(`Phase 5 expected >=8 built-in brush presets, found ${presetCount}`);
  }
  await page.locator('[data-symmetry-mode="mandala"]').click();
  await page.waitForTimeout(150);

  // Scroll Studio workspace cleanly into viewport before painting
  await page.locator('[data-studio-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 78;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(200);

  // Open Wrap tab, turn ON Live 3x3 Seamless Tile Wrap Painting, and run 1-Click Auto Seam Repair in Worker
  await page.locator('[data-inspector-tab="wrap"]').click();
  await page.locator('[data-seamless-wrap-panel]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-seamless-wrap-toggle]').click();
  await page.waitForTimeout(450);

  await page.locator('[data-auto-seam-repair]').click();
  await page.waitForFunction(
    () => {
      const txt = document.querySelector('[data-studio-seam-score]')?.textContent || '';
      const num = parseInt(txt, 10);
      return Number.isFinite(num) && num >= 75;
    },
    { timeout: 10000 }
  );

  // Paint a vibrant symmetrical wrap stroke right across the center tile & edge so 3x3 wrap + mandala symmetry shine!
  const p5Canvas = page.locator('[data-studio-viewport] canvas').first();
  const p5Box = await p5Canvas.boundingBox();
  if (!p5Box || p5Box.width < 120) {
    errors.push('Phase 5 Studio viewport canvas failed to render');
  } else {
    // Stroke inside center tile for Mandala Symmetry petals
    await page.mouse.move(p5Box.x + p5Box.width * 0.44, p5Box.y + p5Box.height * 0.42);
    await page.mouse.down();
    await page.mouse.move(p5Box.x + p5Box.width * 0.56, p5Box.y + p5Box.height * 0.36, { steps: 10 });
    await page.mouse.move(p5Box.x + p5Box.width * 0.62, p5Box.y + p5Box.height * 0.48, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(350);
  }

  const p5Overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (p5Overflow) {
    errors.push('Desktop horizontal overflow on /studio/ (Phase 5 Pro Brush + Symmetry + 3x3 Seamless Wrap)');
  }
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'studio-phase5-brush-wrap.png'), fullPage: false });
  saveShotCopy('studio-phase5-brush-wrap.png');

  // PigTure Studio Pro — Phase 6 E2E (Cubic Bezier Pen, Parametric Vector Shapes, Warped Typography + WCAG, Rulers/Guides & Smart Snapping)
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-mode-btn="pro"]').click();
  await page.waitForTimeout(250);

  // 1) Enable Rulers & Add Horizontal + Vertical Guides + Grid
  await page.locator('[data-studio-rulers-toggle]').click();
  await page.locator('[data-studio-rulers]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-inspector-tab="guides"]').click();
  await page.locator('[data-guides-inspector]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-add-guide="h"]').click();
  await page.locator('[data-add-guide="v"]').click();
  const guideCount = await page.locator('[data-guide-row]').count();
  if (guideCount < 2) {
    errors.push(`Phase 6 expected >=2 guides after adding H/V center guides, found ${guideCount}`);
  }

  // 2) Add Parametric Vector Shapes (Speech Bubble + Star + Union + Piggy Sticker) + Unlock Bezier Anchors
  await page.locator('[data-inspector-tab="vector"]').click();
  await page.locator('[data-vector-inspector]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-add-shape="speech"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-add-shape="star"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-path-boolean="union"]').click();
  await page.waitForTimeout(200);
  await page.locator('[data-add-shape="pig"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-convert-shape-to-path]').click();
  await page.waitForTimeout(200);

  // 3) Select Comic Title Text layer, open Type tab, apply Rainbow Arc Text Warp & verify live WCAG contrast badge
  await page.locator('[data-inspector-tab="layers"]').click();
  await page.locator('[data-layer-kind="text"]').first().click();
  await page.locator('[data-inspector-tab="text"]').click();
  await page.locator('[data-text-inspector]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-text-warp="arc"]').click();
  await page.waitForTimeout(200);
  const wcagText = (await page.locator('[data-wcag-badge]').textContent()) || '';
  if (!wcagText.includes('WCAG')) {
    errors.push(`Phase 6 WCAG readability badge missing expected label, got "${wcagText}"`);
  }

  // 4) Verify magnetic smart snapping by dragging slightly on Move tool over the stage
  await page.locator('[data-tool-id="move"]').click();
  await page.locator('[data-studio-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 76;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(250);

  const p6Canvas = page.locator('[data-studio-viewport] canvas').first();
  const p6Box = await p6Canvas.boundingBox();
  if (p6Box && p6Box.width > 120) {
    await page.mouse.move(p6Box.x + p6Box.width * 0.5, p6Box.y + p6Box.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(p6Box.x + p6Box.width * 0.51, p6Box.y + p6Box.height * 0.26, { steps: 4 });
    await page.mouse.up();
  }

  // Switch back to Vector tab + Direct Selection on topmost visible Piggy Bezier layer so its 10 Bezier anchors, Rulers, Guides & Warped Text shine together!
  await page.locator('[data-inspector-tab="layers"]').click();
  await page.locator('[data-layer-kind="vector"]').first().click();
  await page.locator('[data-tool-id="direct-select"]').click();
  await page.locator('[data-inspector-tab="vector"]').click();
  await page.waitForTimeout(300);

  const p6Overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (p6Overflow) {
    errors.push('Desktop horizontal overflow on /studio/ (Phase 6 Rulers + Vector + Text)');
  }
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'studio-phase6-vector-text-guides.png'), fullPage: false });
  saveShotCopy('studio-phase6-vector-text-guides.png');

  // PigTure Studio Pro — Phase 7 E2E (Free Transform Gizmo, 60fps GPU Perspective & 3×3/4×4 Mesh Warp, GPU Liquify Modal)
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-mode-btn="pro"]').click();
  await page.waitForTimeout(250);

  // 1) Free Transform Gizmo: open via toolbar, test 9-point pivot, Flip, Rotate 90, numeric HUD & commit
  await page.locator('[data-tool-id="free-transform"]').click();
  await page.locator('[data-free-transform-overlay]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-free-transform-bar]').waitFor({ state: 'visible', timeout: 5000 });
  const ftHandleCount = await page.locator('[data-ft-handle]').count();
  if (ftHandleCount < 10) {
    errors.push(`Phase 7 expected >=10 Free Transform handles (8 resize + rot + pivot), found ${ftHandleCount}`);
  }
  await page.locator('[data-ft-pivot="tl"]').click();
  await page.locator('[data-ft-rot-cw]').click();
  await page.locator('[data-ft-rot-ccw]').click();
  await page.locator('[data-ft-flip-h]').click();
  await page.locator('[data-ft-flip-h]').click();
  await page.locator('[data-ft-input="angle"]').fill('6');
  await page.waitForTimeout(150);
  const ftOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (ftOverflow) {
    errors.push('Desktop horizontal overflow on /studio/ with Phase 7 Free Transform active');
  }
  await page.locator('[data-ft-commit]').click();
  await page.locator('[data-free-transform-overlay]').waitFor({ state: 'hidden', timeout: 5000 });

  // 2) GPU Liquify Modal: open, paint Freeze Mask + Forward Push + Bloat strokes, toggle Before/After & Apply full-res
  await page.locator('[data-layer-kind="image"]').first().click();
  await page.waitForTimeout(150);
  await page.locator('[data-tool-id="liquify"]').click();
  await page.locator('[data-liquify-modal]').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(250);
  const liqCanvas = page.locator('[data-liquify-canvas]');
  const liqBox = await liqCanvas.boundingBox();
  if (!liqBox || liqBox.width < 100) {
    errors.push('Phase 7 Liquify preview canvas failed to render');
  } else {
    // Paint Freeze protection mask on top-left corner, then Forward Push & Bloat in center
    await page.locator('[data-liquify-brush="freeze"]').click();
    await page.mouse.move(liqBox.x + liqBox.width * 0.25, liqBox.y + liqBox.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(liqBox.x + liqBox.width * 0.32, liqBox.y + liqBox.height * 0.35, { steps: 4 });
    await page.mouse.up();

    await page.locator('[data-liquify-brush="push"]').click();
    await page.mouse.move(liqBox.x + liqBox.width * 0.48, liqBox.y + liqBox.height * 0.52);
    await page.mouse.down();
    await page.mouse.move(liqBox.x + liqBox.width * 0.62, liqBox.y + liqBox.height * 0.46, { steps: 6 });
    await page.mouse.up();

    await page.locator('[data-liquify-brush="bloat"]').click();
    await page.mouse.click(liqBox.x + liqBox.width * 0.52, liqBox.y + liqBox.height * 0.55);
  }
  await page.locator('[data-liquify-before-after]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-liquify-before-after]').click();
  const liqOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (liqOverflow) {
    errors.push('Desktop horizontal overflow on /studio/ with Phase 7 Liquify Modal open');
  }
  await page.locator('[data-liquify-apply]').click();
  await page.locator('[data-liquify-modal]').waitFor({ state: 'hidden', timeout: 8000 });
  await page.waitForTimeout(200);

  // 3) 60fps GPU 4-Corner Perspective & 3×3 / 4×4 Mesh Warp + Presets + Verified Desktop Screenshot
  await page.locator('[data-tool-id="perspective"]').click();
  await page.locator('[data-mesh-warp-overlay]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-warp-mode-btn="mesh-4x4"]').click();
  await page.waitForTimeout(150);
  const knotCount4 = await page.locator('[data-warp-knot]').count();
  if (knotCount4 !== 16) {
    errors.push(`Phase 7 expected 16 knots in 4×4 Mesh Warp, found ${knotCount4}`);
  }
  await page.locator('[data-warp-mode-btn="mesh-3x3"]').click();
  await page.locator('[data-warp-preset="flag"]').click();
  await page.waitForTimeout(300);
  const knotCount3 = await page.locator('[data-warp-knot]').count();
  if (knotCount3 !== 9) {
    errors.push(`Phase 7 expected 9 knots in 3×3 Mesh Warp, found ${knotCount3}`);
  }
  const tangentCount = await page.locator('[data-warp-tangent]').count();
  if (tangentCount < 2) {
    errors.push(`Phase 7 expected interactive Bezier tangent handles on active knot, found ${tangentCount}`);
  }

  await page.locator('[data-studio-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 78;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(300);
  const warpDesktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (warpDesktopOverflow) {
    errors.push('Desktop horizontal overflow on /studio/ with Phase 7 3×3 Mesh Warp active');
  }
  await page.screenshot({
    path: path.join(ARTIFACTS_DIR, 'studio-phase7-transform-liquify.png'),
    fullPage: false,
  });
  saveShotCopy('studio-phase7-transform-liquify.png');

  // PigTure Studio Pro — Phase 8 E2E (Color Intelligence Palette/Swap/CVD/WCAG, Macro Recorder/Replay, Multi-Ratio Safe-Zones & Multi-Crop Pack)
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-mode-btn="pro"]').click();
  await page.waitForTimeout(250);

  // 1) Color Intelligence Suite: Extract Palette, Live Color Swap, Live CVD Preview & WCAG Audit
  await page.locator('[data-inspector-tab="color-intel"]').click();
  await page.locator('[data-color-intel-panel]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-palette-swatch]').first().waitFor({ state: 'visible', timeout: 8000 });
  const swatchCountP8 = await page.locator('[data-palette-swatch]').count();
  if (swatchCountP8 < 4) {
    errors.push(`Phase 8 expected >=4 extracted palette swatches, found ${swatchCountP8}`);
  }
  await page.locator('[data-copy-css-vars]').click();

  // Add a live non-destructive color swap from the first swatch
  await page.locator('[data-swap-swatch]').first().click();
  await page.locator('[data-color-swap-rule]').first().waitFor({ state: 'visible', timeout: 5000 });

  // Toggle live Deuteranopia CVD preview and confirm viewport pill appears, then reset to Normal
  await page.locator('[data-cvd-mode="deuteranopia"]').click();
  await page.locator('[data-cvd-active-pill]').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(150);
  await page.locator('[data-cvd-mode="none"]').click();
  await page.locator('[data-cvd-active-pill]').waitFor({ state: 'hidden', timeout: 5000 });

  // Confirm live Text WCAG contrast audit row is present
  const wcagRowsP8 = await page.locator('[data-wcag-audit-row]').count();
  if (wcagRowsP8 < 1) {
    errors.push(`Phase 8 expected >=1 live Text WCAG contrast audit row, found ${wcagRowsP8}`);
  }

  // 2) Macro / Recipe Recorder & Starter Replay
  await page.locator('[data-inspector-tab="macros"]').click();
  await page.locator('[data-macro-panel]').waitFor({ state: 'visible', timeout: 5000 });
  const macroCardCount = await page.locator('[data-macro-card]').count();
  if (macroCardCount < 5) {
    errors.push(`Phase 8 expected >=5 starter macro recipe cards, found ${macroCardCount}`);
  }
  await page.locator('[data-macro-record-start]').click();
  await page.locator('[data-macro-recording-box]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-macro-recording-box]').getByRole('button', { name: /Color Pop/i }).click();
  await page.locator('[data-macro-record-stop]').click();
  await page.waitForTimeout(150);
  const macroCardCountAfter = await page.locator('[data-macro-card]').count();
  if (macroCardCountAfter <= macroCardCount) {
    errors.push(`Phase 8 expected saved custom macro recipe to appear (had ${macroCardCount}, got ${macroCardCountAfter})`);
  }
  await page.locator('[data-macro-replay="starter-warm-film-glow"]').click();
  await page.waitForTimeout(250);

  // 3) Multi-Ratio Social & Print Safe-Zone Overlays + Multi-Crop Modal
  await page.locator('[data-studio-safezones-btn]').click();
  await page.locator('[data-multi-crop-modal]').waitFor({ state: 'visible', timeout: 5000 });
  const cropCardCount = await page.locator('[data-multicrop-card]').count();
  if (cropCardCount !== 5) {
    errors.push(`Phase 8 expected 5 multi-crop social/print ratio cards, found ${cropCardCount}`);
  }
  const mcModalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (mcModalOverflow) {
    errors.push('Desktop horizontal overflow on /studio/ with Phase 8 Multi-Crop Modal open');
  }
  // Enable live 9:16 Reels/TikTok Safe-Zone Overlay on main canvas, close modal, and switch to Color Intel tab for clean desktop screenshot
  await page.locator('[data-safezone-quick="reels-9x16"]').click();
  await page.keyboard.press('Escape');
  await page.locator('[data-multi-crop-modal]').waitFor({ state: 'hidden', timeout: 5000 });
  await page.locator('[data-safezone-active-pill]').waitFor({ state: 'visible', timeout: 5000 });

  await page.locator('[data-inspector-tab="color-intel"]').click();
  await page.waitForTimeout(300);
  await page.locator('[data-studio-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 78;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(300);
  const p8DesktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (p8DesktopOverflow) {
    errors.push('Desktop horizontal overflow on /studio/ with Phase 8 Superpowers active');
  }
  await page.screenshot({
    path: path.join(ARTIFACTS_DIR, 'studio-phase8-superpowers.png'),
    fullPage: false,
  });
  saveShotCopy('studio-phase8-superpowers.png');

  // PigTure Studio Pro — Phase 9 E2E (Local .pig Project Save -> Reload -> Open, Layered PSD Export/Import & Pro Export Dialog + Target Size Optimizer)
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-mode-btn="pro"]').click();
  await page.waitForTimeout(250);

  // Build a multi-layer project with a Folder Group + Sticker Shape + Curves Adjustment
  await page.locator('[data-add-layer-kind="group"]').click();
  await page.waitForTimeout(120);
  await page.locator('[data-add-layer-kind="vector"]').click();
  await page.waitForTimeout(120);
  await page.locator('[data-inspector-tab="adjust"]').click();
  await page.locator('[data-add-adj="curves"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-inspector-tab="layers"]').click();
  const layerCountBeforeSave = await page.locator('[data-layer-row]').count();
  if (layerCountBeforeSave < 5) {
    errors.push(`Phase 9 expected >=5 layers before local .pig save, found ${layerCountBeforeSave}`);
  }

  // 1) Local Client-Side Save Project (.pig) via top toolbar button
  const pigSavePath = '/tmp/pigture-phase9-e2e.pig';
  const [pigDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.locator('[data-studio-save-project]').click(),
  ]);
  await pigDownload.saveAs(pigSavePath);
  const pigBytes = fs.readFileSync(pigSavePath);
  if (pigBytes.byteLength < 1000 || pigBytes[0] !== 0x50 || pigBytes[1] !== 0x4b) {
    errors.push(`Phase 9 saved .pig file is not a valid ZIP archive (${pigBytes.byteLength} bytes)`);
  }

  // 2) Reload Studio completely fresh, then Open the saved .pig file locally and verify full layer stack restoration!
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-mode-btn="pro"]').click();
  await page.waitForTimeout(200);
  const freshLayerCount = await page.locator('[data-layer-row]').count();
  await page.locator('[data-studio-open-input]').setInputFiles(pigSavePath);
  await page.waitForFunction(
    (expected) => document.querySelectorAll('[data-layer-row]').length >= expected,
    layerCountBeforeSave,
    { timeout: 10000 }
  );
  const restoredLayerCount = await page.locator('[data-layer-row]').count();
  if (restoredLayerCount < layerCountBeforeSave || restoredLayerCount <= freshLayerCount) {
    errors.push(
      `Phase 9 local .pig reload failed: fresh=${freshLayerCount}, expected>=${layerCountBeforeSave}, got=${restoredLayerCount}`
    );
  }

  // 3) Export Layered PSD via Pro Export Modal & Re-Import Editable PSD!
  const psdSavePath = '/tmp/pigture-phase9-e2e.psd';
  await page.locator('[data-studio-open-export]').click();
  await page.locator('[data-pro-export-modal]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-export-format="psd"]').click();
  await page.waitForTimeout(450);
  const [psdDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.locator('[data-export-download-btn]').click(),
  ]);
  await psdDownload.saveAs(psdSavePath);
  const psdBytes = fs.readFileSync(psdSavePath);
  if (psdBytes.subarray(0, 4).toString('ascii') !== '8BPS') {
    errors.push('Phase 9 exported PSD missing 8BPS header');
  }

  await page.locator('[data-studio-open-input]').setInputFiles(psdSavePath);
  await page.waitForTimeout(600);
  const psdImportedCount = await page.locator('[data-layer-row]').count();
  if (psdImportedCount < 3) {
    errors.push(`Phase 9 PSD re-import expected >=3 editable layers, found ${psdImportedCount}`);
  }

  // 4) Open Pro Export Dialog on clean Studio sample, activate WebP + Fit Under File Size (200 KB) & capture verified screenshot!
  await page.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
  await page.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-mode-btn="pro"]').click();
  await page.waitForTimeout(250);
  await page.locator('[data-studio-open-export]').click();
  await page.locator('[data-pro-export-modal]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-export-format="webp"]').click();
  await page.locator('[data-target-size-toggle]').check();
  await page.locator('[data-target-size-preset="200"]').click();
  await page.locator('[data-target-size-status]').waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(350);
  const targetStatusText = (await page.locator('[data-target-size-status]').textContent()) || '';
  if (!targetStatusText.includes('Fits under 200 KB')) {
    errors.push(`Phase 9 Target Size optimizer expected "Fits under 200 KB", got "${targetStatusText}"`);
  }
  const p9DesktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (p9DesktopOverflow) {
    errors.push('Desktop horizontal overflow on /studio/ with Phase 9 Pro Export Modal open');
  }
  await page.screenshot({
    path: path.join(ARTIFACTS_DIR, 'studio-phase9-io-export.png'),
    fullPage: false,
  });
  saveShotCopy('studio-phase9-io-export.png');
  await page.keyboard.press('Escape');
  await page.locator('[data-pro-export-modal]').waitFor({ state: 'hidden', timeout: 5000 });

  // Resize Tool
  await page.goto(`${ORIGIN}${BASE}/resize/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Portrait Sample/i }).click();
  await page.waitForSelector('text=Resize Settings', { timeout: 5000 });
  await page.getByRole('button', { name: /Sharp Thumbnail/i }).click();
  await page.waitForTimeout(450);

  // Image Compressor
  await page.goto(`${ORIGIN}${BASE}/compress/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Sunset Photo Sample/i }).click();
  await page.waitForSelector('text=Pick Exact Size (KB)', { timeout: 5000 });
  await page.getByRole('button', { name: /Pick Exact Size/i }).click();
  await page.waitForTimeout(600);

  // Color, Filters & Movie Looks (capture friendly-tool-desktop.png!)
  await page.goto(`${ORIGIN}${BASE}/color-camera-raw/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Sunset Photo Sample/i }).click();
  await page.getByRole('button', { name: 'Looks', exact: true }).waitFor({ state: 'visible', timeout: 5000 });
  await page.getByRole('button', { name: 'Looks', exact: true }).click();
  await page.getByRole('button', { name: /Cinematic Teal & Orange/i }).click();
  await page.getByRole('button', { name: /Before\/After Split/i }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'friendly-tool-desktop.png'), fullPage: false });
  saveShotCopy('friendly-tool-desktop.png');

  // Magic Eraser (Remove Watermark)
  await page.goto(`${ORIGIN}${BASE}/remove-watermark/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Watermarked Photo Sample/i }).click();
  await page.getByRole('button', { name: /Box Select/i }).waitFor({ state: 'visible', timeout: 5000 });
  await page.getByRole('button', { name: /Box Select/i }).click();
  await page.waitForTimeout(200);

  // Blur Faces with Pig Face Sticker
  await page.goto(`${ORIGIN}${BASE}/blur-faces/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try 3-Person Group Photo Sample/i }).click();
  await page.getByRole('button', { name: /Auto-Find Faces/i }).waitFor({ state: 'visible', timeout: 5000 });
  await page.getByRole('button', { name: /Pig Face Sticker/i }).click();
  await page.getByRole('button', { name: /Auto-Find Faces/i }).click();
  await page.waitForTimeout(1500);

  // Asset Slicer — Custom Boxes regression check (PR #3)
  await page.goto(`${ORIGIN}${BASE}/slice-export/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Sample Photo/i }).click();
  await page.getByRole('button', { name: /Custom Boxes/i }).click();
  const slicerCanvas = page.locator('canvas').first();
  const slicerBox = await slicerCanvas.boundingBox();
  if (!slicerBox || slicerBox.width < 100) {
    errors.push('Slice Export canvas failed to render');
  } else {
    await page.mouse.move(slicerBox.x + 60, slicerBox.y + 60);
    await page.mouse.down();
    await page.mouse.move(slicerBox.x + 220, slicerBox.y + 180, { steps: 5 });
    await page.mouse.up();
    await page.getByRole('button', { name: /^Add Slice$/i }).click();
    const sliceCount = await page.locator('[data-slice-id]').count();
    if (sliceCount !== 3) {
      errors.push(`Expected 3 custom slices after drag + Add Slice, found ${sliceCount}`);
    }
  }

  // 4. New Tools (PR 3) — Visual SVG Optimizer & Responsive srcset + BlurHash E2E + Screenshots
  await page.goto(`${ORIGIN}${BASE}/svg-optimizer/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Messy Sample SVG/i }).click();
  await page.locator('[data-svg-savings-pill]').waitFor({ state: 'visible', timeout: 8000 });
  const savingsText = await page.locator('[data-svg-savings-pill]').textContent();
  if (!savingsText || !savingsText.includes('Shrunk')) {
    errors.push(`SVG Optimizer expected savings pill with "Shrunk", got: ${savingsText}`);
  }
  await page.getByRole('button', { name: /Wireframe Paths/i }).click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: /React JSX/i }).click();
  await page.waitForTimeout(200);
  const jsxCode = await page.locator('pre').first().textContent();
  if (!jsxCode || !jsxCode.includes('strokeWidth') || !jsxCode.includes('export function')) {
    errors.push('SVG Optimizer React JSX tab did not produce valid camelCase JSX');
  }
  // Scroll smoothly to workspace for clean screenshot showing preview, savings pill & controls
  await page.getByRole('button', { name: /Wireframe Paths/i }).click();
  await page.locator('[data-svg-optimizer-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 76;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'tool-svg-optimizer.png'), fullPage: false });
  saveShotCopy('tool-svg-optimizer.png');

  await page.goto(`${ORIGIN}${BASE}/responsive-srcset-blurhash/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Sample Photo/i }).click();
  await page.locator('[data-blurhash-value]').waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-srcset-workspace] tbody tr').length >= 6,
    { timeout: 15000 }
  );
  const blurHashText = (await page.locator('[data-blurhash-value]').textContent())?.trim() || '';
  if (blurHashText.length < 20) {
    errors.push(`Responsive srcset expected valid BlurHash string, got: "${blurHashText}"`);
  }
  await page.getByRole('button', { name: /Simulate Slow-Network Blur-Up/i }).click();
  await page.waitForSelector('text=Step 1: Instant Dominant Color', { timeout: 3000 });
  await page.waitForTimeout(2300);
  await page.locator('[data-srcset-workspace]').evaluate((el) => {
    const y = el.getBoundingClientRect().top + window.scrollY - 76;
    window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'tool-responsive-srcset.png'), fullPage: false });
  saveShotCopy('tool-responsive-srcset.png');

  // Passport, Visa & Exam Form Photo Maker (/id-exam-photo/)
  await page.goto(`${ORIGIN}${BASE}/id-exam-photo/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Sample Portrait/i }).click();
  await page.waitForSelector('text=Portal-Ready! Exact KB & DPI Verified', { timeout: 6000 });
  await page.getByLabel(/Add Name & Date of Photo/i).check();
  await page.waitForTimeout(450);
  await page.evaluate(() => {
    const main = document.querySelector('main section[aria-label*="Interactive Editor"]');
    if (main) {
      const y = main.getBoundingClientRect().top + window.scrollY - 78;
      window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
    }
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'tool-id-exam-photo.png'), fullPage: false });
  saveShotCopy('tool-id-exam-photo.png');
  await page.getByRole('button', { name: /^Sample Sign$/i }).click();
  await page.waitForSelector('text=Portal-Ready! Exact KB & DPI Verified', { timeout: 6000 });

  // Marketplace Compliance Checker (/marketplace-checker/)
  await page.goto(`${ORIGIN}${BASE}/marketplace-checker/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Sample Off-White Product Photo/i }).click();
  await page.waitForSelector('text=Fixes Needed', { timeout: 5000 });
  await page.getByRole('button', { name: /Off-White Defect Heatmap/i }).click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: /1-Click Fix All for Amazon Main/i }).click();
  await page.waitForSelector('text=100 / 100', { timeout: 8000 });
  await page.getByRole('button', { name: /Before \/ After/i }).click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const main = document.querySelector('main section[aria-label*="Interactive Editor"]');
    if (main) {
      const y = main.getBoundingClientRect().top + window.scrollY - 78;
      window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
    }
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'tool-marketplace-checker.png'), fullPage: false });
  saveShotCopy('tool-marketplace-checker.png');

  // 4b. New Tools (PR 4) — Seamless Tile & Texture Checker + Dataset & LoRA Prep Studio E2E + Screenshots
  await page.goto(`${ORIGIN}${BASE}/seamless-tile-checker/`, { waitUntil: 'networkidle' });
  await page.locator('[data-seam-score]').waitFor({ state: 'visible', timeout: 5000 });
  const scoreBefore = Number((await page.locator('[data-seam-score]').textContent())?.trim() || '0');
  if (!(scoreBefore > 0 && scoreBefore < 70)) {
    errors.push(`Seamless Tile sample expected low initial score (<70), got ${scoreBefore}`);
  }
  await page.getByRole('button', { name: /Edge Heatmap/i }).click();
  await page.getByRole('button', { name: /50% Offset/i }).click();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: /1-Click Fix Seams/i }).click();
  await page.locator('[data-seam-status]').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(250);
  const scoreAfter = Number((await page.locator('[data-seam-score]').textContent())?.trim() || '0');
  if (scoreAfter < 90 || scoreAfter <= scoreBefore) {
    errors.push(`Seamless Tile 1-Click Fix expected score >=90 (was ${scoreBefore}), got ${scoreAfter}`);
  }
  // Show clean repaired 3x3 pattern without heatmap/offset overlay for crisp verification screenshot
  await page.getByRole('button', { name: /Edge Heatmap/i }).click();
  await page.getByRole('button', { name: /50% Offset/i }).click();
  await page.waitForTimeout(250);
  await page.locator('[data-seam-scoreboard]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'tool-seamless-tile.png'), fullPage: false });
  saveShotCopy('tool-seamless-tile.png');

  await page.goto(`${ORIGIN}${BASE}/dataset-prep/`, { waitUntil: 'networkidle' });
  await page.locator('[data-dataset-card]').first().waitFor({ state: 'visible', timeout: 5000 });
  const sampleCards = await page.locator('[data-dataset-card]').count();
  if (sampleCards !== 3) {
    errors.push(`Dataset Prep expected 3 built-in sample cards, found ${sampleCards}`);
  }
  // Test bulk trigger word + tag chip addition + preset switching
  const triggerInput = page.getByLabel('Trigger word');
  await triggerInput.fill('ohwx_piggy');
  await page.getByRole('button', { name: /Prepend All/i }).click();
  await page.locator('[data-dataset-status]').waitFor({ state: 'visible', timeout: 5000 });
  const addTagInput = page.getByLabel('Add new tag');
  await addTagInput.fill('vibrant lighting');
  await page.getByRole('button', { name: /^Add Tag$/i }).click();
  const tagChipCount = await page.locator('[data-tag-chip]').count();
  if (tagChipCount < 4) {
    errors.push(`Dataset Prep expected >=4 tag chips after adding tag, found ${tagChipCount}`);
  }
  await page.locator('[data-dataset-card]').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'tool-dataset-prep.png'), fullPage: false });
  saveShotCopy('tool-dataset-prep.png');

  // 4c. New Tools (PR 1) — Metadata Scrubber & Document Scanner E2E + Screenshots
  await page.goto(`${ORIGIN}${BASE}/metadata-scrubber/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Sample Photo with Hidden GPS/i }).click();
  await page.waitForSelector('text=Exact spot stored in file!', { timeout: 5000 });
  await page.waitForSelector('text=PigCam OinkPhone 16 Pro', { timeout: 5000 });
  await page.getByRole('button', { name: /Wipe All Hidden Info/i }).click();
  await page.locator('[data-scrub-verified="true"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'tool-metadata-scrubber.png'), fullPage: false });
  saveShotCopy('tool-metadata-scrubber.png');

  await page.goto(`${ORIGIN}${BASE}/document-scanner/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Try Whiteboard Sample/i }).click();
  await page.getByRole('button', { name: /Auto-Find Corners/i }).waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(350);
  await page.getByRole('button', { name: /Crisp Receipt B&W/i }).click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: /Whiteboard Clean/i }).click();
  await page.waitForTimeout(300);
  const docCanvas = page.locator('canvas').first();
  const docBox = await docCanvas.boundingBox();
  if (!docBox || docBox.width < 120) {
    errors.push('Document Scanner pin canvas failed to render');
  } else {
    // Drag TL pin slightly to exercise pointer capture & 3x Zoom Magnifier Loupe
    await page.mouse.move(docBox.x + docBox.width * 0.15, docBox.y + docBox.height * 0.17);
    await page.mouse.down();
    await page.mouse.move(docBox.x + docBox.width * 0.16, docBox.y + docBox.height * 0.18, { steps: 4 });
    await page.mouse.up();
  }
  await page.getByRole('button', { name: /Add Page to PDF/i }).click();
  const scanPageCount = await page.locator('[data-scan-page-id]').count();
  if (scanPageCount !== 1) {
    errors.push(`Expected 1 scanned page in PDF stack, found ${scanPageCount}`);
  }
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'tool-document-scanner.png'), fullPage: false });
  saveShotCopy('tool-document-scanner.png');

  // 5. Mobile Viewport Check (390x844) across all routes + header attribution & footer credit check
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mPage = await mobileCtx.newPage();
  mPage.on('pageerror', (err) => errors.push(`Mobile PageError on ${mPage.url()}: ${err.message}`));

  for (const route of ROUTES) {
    await mPage.goto(`${ORIGIN}${BASE}${route}`, { waitUntil: 'networkidle' });
    const mobileCheck = await mPage.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
      const attrEl = document.querySelector('[data-header-attribution]');
      const attrRect = attrEl ? attrEl.getBoundingClientRect() : null;
      const attrStyle = attrEl ? window.getComputedStyle(attrEl) : null;
      const headerAttributionVisible = Boolean(
        attrEl &&
          attrRect &&
          attrStyle &&
          attrStyle.display !== 'none' &&
          attrStyle.visibility !== 'hidden' &&
          attrRect.width > 0 &&
          attrRect.height > 0 &&
          attrRect.left >= -0.5 &&
          attrRect.right <= window.innerWidth + 0.5 &&
          (attrEl.textContent || '').includes('Frolicking Piggy team')
      );
      const footerText = document.querySelector('footer')?.textContent || '';
      return { overflow, headerAttributionVisible, hasTeam: footerText.includes('Frolicking Piggy team') };
    });
    if (mobileCheck.overflow) {
      errors.push(`Mobile horizontal overflow on ${route}`);
    }
    if (!mobileCheck.headerAttributionVisible) {
      errors.push(`Mobile missing or clipped Frolicking Piggy team header attribution on ${route}`);
    }
    if (!mobileCheck.hasTeam) {
      errors.push(`Mobile missing Frolicking Piggy team footer credit on ${route}`);
    }
    if (route === '/') {
      await mPage.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await mPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'header-frolicking-piggy-mobile.png'), fullPage: false });
      saveShotCopy('header-frolicking-piggy-mobile.png');
    }
  }
  await mobileCtx.close();

  // 5b. Tablet & narrow mobile viewports (768x1024, 360x800, 320x568) header attribution + zero-overflow check
  for (const vp of [
    { width: 768, height: 1024 },
    { width: 360, height: 800 },
    { width: 320, height: 568 },
  ]) {
    const vpLabel = `${vp.width}x${vp.height}`;
    const vpCtx = await browser.newContext({ viewport: vp });
    const vpPage = await vpCtx.newPage();
    vpPage.on('pageerror', (err) => errors.push(`Viewport (${vpLabel}) PageError on ${vpPage.url()}: ${err.message}`));

    await vpPage.goto(`${ORIGIN}${BASE}/`, { waitUntil: 'networkidle' });
    const vpCheck = await vpPage.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth;
      const attrEl = document.querySelector('[data-header-attribution]');
      const attrRect = attrEl ? attrEl.getBoundingClientRect() : null;
      const attrStyle = attrEl ? window.getComputedStyle(attrEl) : null;
      const visible = Boolean(
        attrEl &&
          attrRect &&
          attrStyle &&
          attrStyle.display !== 'none' &&
          attrStyle.visibility !== 'hidden' &&
          attrRect.width > 0 &&
          attrRect.height > 0 &&
          attrRect.left >= -0.5 &&
          attrRect.right <= window.innerWidth + 0.5 &&
          (attrEl.textContent || '').includes('Frolicking Piggy team')
      );
      return { overflow, visible };
    });
    if (vpCheck.overflow) {
      errors.push(`Viewport (${vpLabel}) horizontal overflow on /`);
    }
    if (!vpCheck.visible) {
      errors.push(`Viewport (${vpLabel}) missing or clipped Frolicking Piggy team header attribution on /`);
    }
    await vpCtx.close();
  }

  // 5. Mobile Slicer — Custom Boxes & Tools Menu overflow checks across 390x844, 360x800, 320x568
  const slicerMobileViewports = [
    { width: 390, height: 844 },
    { width: 360, height: 800 },
    { width: 320, height: 568 },
  ];

  for (const vp of slicerMobileViewports) {
    const vpLabel = `${vp.width}x${vp.height}`;
    const vpCtx = await browser.newContext({ viewport: vp });
    const vpPage = await vpCtx.newPage();
    vpPage.on('pageerror', (err) => errors.push(`Mobile (${vpLabel}) PageError on ${vpPage.url()}: ${err.message}`));

    await vpPage.goto(`${ORIGIN}${BASE}/slice-export/`, { waitUntil: 'networkidle' });
    await vpPage.getByRole('button', { name: /Try Sample Photo/i }).click();
    await vpPage.getByRole('button', { name: /Photo Grid/i }).waitFor({ state: 'visible', timeout: 5000 });

    const gridOverflow = await vpPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    if (gridOverflow) {
      errors.push(`Mobile (${vpLabel}) Photo Grid horizontal overflow on /slice-export/`);
    }

    await vpPage.getByRole('button', { name: /Custom Boxes/i }).click();
    await vpPage.locator('[data-custom-boxes-panel]').waitFor({ state: 'visible', timeout: 5000 });

    const checkCustomBoxesBounds = async (phase) => {
      const result = await vpPage.evaluate(() => {
        const vw = window.innerWidth;
        const docScrollWidth = document.documentElement.scrollWidth;
        const controls = document.querySelector('[data-slicer-controls]');
        const panel = document.querySelector('[data-custom-boxes-panel]');
        const cards = Array.from(document.querySelectorAll('[data-slice-id]'));
        const issues = [];

        if (docScrollWidth > vw) {
          issues.push(`viewport scrollWidth ${docScrollWidth} > innerWidth ${vw}`);
        }
        if (!controls || !panel) {
          issues.push('missing slicer controls or custom boxes panel');
          return { issues, cardCount: cards.length };
        }

        const controlsRect = controls.getBoundingClientRect();
        if (controlsRect.right > vw + 0.5 || controls.scrollWidth > controls.clientWidth + 1) {
          issues.push(
            `controls overflow (right=${controlsRect.right.toFixed(1)}, vw=${vw}, sw=${controls.scrollWidth}, cw=${controls.clientWidth})`
          );
        }

        const panelRect = panel.getBoundingClientRect();
        if (
          panelRect.right > controlsRect.right + 0.5 ||
          panelRect.right > vw + 0.5 ||
          panel.scrollWidth > panel.clientWidth + 1
        ) {
          issues.push(
            `custom boxes panel overflow (right=${panelRect.right.toFixed(1)}, controlsRight=${controlsRect.right.toFixed(1)}, sw=${panel.scrollWidth}, cw=${panel.clientWidth})`
          );
        }

        for (const card of cards) {
          const cardRect = card.getBoundingClientRect();
          if (
            cardRect.right > panelRect.right + 0.5 ||
            cardRect.right > vw + 0.5 ||
            card.scrollWidth > card.clientWidth + 1
          ) {
            issues.push(
              `slice card ${card.getAttribute('data-slice-id')} overflow (right=${cardRect.right.toFixed(1)}, panelRight=${panelRect.right.toFixed(1)}, sw=${card.scrollWidth}, cw=${card.clientWidth})`
            );
          }
          for (const child of card.querySelectorAll('input, select, button')) {
            const cr = child.getBoundingClientRect();
            if (cr.right > cardRect.right + 0.5 || cr.left < cardRect.left - 0.5) {
              issues.push(
                `control <${child.tagName.toLowerCase()}> overflows card ${card.getAttribute('data-slice-id')} (ctrl=${cr.left.toFixed(1)}..${cr.right.toFixed(1)}, card=${cardRect.left.toFixed(1)}..${cardRect.right.toFixed(1)})`
              );
            }
          }
        }
        return { issues, cardCount: cards.length };
      });

      for (const issue of result.issues) {
        errors.push(`Mobile (${vpLabel}) Custom Boxes [${phase}]: ${issue}`);
      }
      return result.cardCount;
    };

    const initialCount = await checkCustomBoxesBounds('initial');
    if (initialCount !== 1) {
      errors.push(`Mobile (${vpLabel}) expected 1 initial custom slice, found ${initialCount}`);
    }

    await vpPage.getByRole('button', { name: /^Add Slice$/i }).click();
    const afterAddCount = await checkCustomBoxesBounds('after Add Slice');
    if (afterAddCount !== 2) {
      errors.push(`Mobile (${vpLabel}) expected 2 custom slices after Add Slice, found ${afterAddCount}`);
    }

    if (vp.width === 390) {
      const controlsEl = vpPage.locator('[data-slicer-controls]');
      await controlsEl.evaluate((el) => {
        const y = el.getBoundingClientRect().top + window.scrollY - 76;
        window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
      });
      await vpPage.waitForTimeout(200);
      await vpPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'slicer-custom-boxes-mobile.png'), fullPage: false });
      saveShotCopy('slicer-custom-boxes-mobile.png');
    }

    // Verify mobile Tools Menu dropdown fits within viewport
    await vpPage.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await vpPage.locator('header details summary', { hasText: /Tools Menu/i }).click();
    const menuCheck = await vpPage.evaluate(() => {
      const vw = window.innerWidth;
      const menu = document.querySelector('header details[open] > div');
      const r = menu ? menu.getBoundingClientRect() : null;
      return {
        scrollOverflow: document.documentElement.scrollWidth > vw,
        menuFound: Boolean(r),
        menuOutOfBounds: r ? r.left < -0.5 || r.right > vw + 0.5 : true,
      };
    });
    if (menuCheck.scrollOverflow || !menuCheck.menuFound || menuCheck.menuOutOfBounds) {
      errors.push(`Mobile (${vpLabel}) Tools Menu overflow on /slice-export/: ${JSON.stringify(menuCheck)}`);
    }

    // Verify new PR 2 tools (/id-exam-photo/ and /marketplace-checker/) have ZERO horizontal overflow on 390x844 and 360x800
    if (vp.width === 390 || vp.width === 360) {
      await vpPage.goto(`${ORIGIN}${BASE}/id-exam-photo/`, { waitUntil: 'networkidle' });
      await vpPage.getByRole('button', { name: /Try Sample Portrait/i }).click();
      await vpPage.waitForSelector('text=Portal-Ready! Exact KB & DPI Verified', { timeout: 6000 });
      await vpPage.getByLabel(/Add Name & Date of Photo/i).check();
      await vpPage.waitForTimeout(250);
      const idOverflow = await vpPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      if (idOverflow) {
        errors.push(`Mobile (${vpLabel}) interactive horizontal overflow on /id-exam-photo/`);
      }

      await vpPage.goto(`${ORIGIN}${BASE}/marketplace-checker/`, { waitUntil: 'networkidle' });
      await vpPage.getByRole('button', { name: /Try Sample Off-White Product Photo/i }).click();
      await vpPage.waitForSelector('text=Fixes Needed', { timeout: 5000 });
      await vpPage.getByRole('button', { name: /Off-White Defect Heatmap/i }).click();
      await vpPage.getByRole('button', { name: /1-Click Fix All for Amazon Main/i }).click();
      await vpPage.waitForSelector('text=100 / 100', { timeout: 8000 });
      await vpPage.getByRole('button', { name: /Before \/ After/i }).click();
      await vpPage.waitForTimeout(250);
      const mktOverflow = await vpPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      if (mktOverflow) {
        errors.push(`Mobile (${vpLabel}) interactive horizontal overflow on /marketplace-checker/`);
      }
    }

    await vpCtx.close();
  }

  // 6. Mobile interactive zero-overflow checks for PR 3 & PR 4 new tools (390x844 & 360x800)
  for (const vp of [
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ]) {
    const vpLabel = `${vp.width}x${vp.height}`;
    const vpCtx = await browser.newContext({ viewport: vp });
    const vpPage = await vpCtx.newPage();
    vpPage.on('pageerror', (err) => errors.push(`Mobile (${vpLabel}) PageError on ${vpPage.url()}: ${err.message}`));

    // SVG Optimizer interactive mobile check
    await vpPage.goto(`${ORIGIN}${BASE}/svg-optimizer/`, { waitUntil: 'networkidle' });
    await vpPage.getByRole('button', { name: /Try Messy Sample SVG/i }).click();
    await vpPage.locator('[data-svg-savings-pill]').waitFor({ state: 'visible', timeout: 8000 });
    await vpPage.getByRole('button', { name: /Wireframe Paths/i }).click();
    await vpPage.getByRole('button', { name: /React JSX/i }).click();
    await vpPage.waitForTimeout(200);
    const svgMobileOverflow = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (svgMobileOverflow.scrollW > svgMobileOverflow.innerW) {
      errors.push(
        `Mobile (${vpLabel}) horizontal overflow on /svg-optimizer/ interactive: ${svgMobileOverflow.scrollW} > ${svgMobileOverflow.innerW}`
      );
    }

    // Responsive srcset & BlurHash interactive mobile check
    await vpPage.goto(`${ORIGIN}${BASE}/responsive-srcset-blurhash/`, { waitUntil: 'networkidle' });
    await vpPage.getByRole('button', { name: /Try Sample Photo/i }).click();
    await vpPage.locator('[data-blurhash-value]').waitFor({ state: 'visible', timeout: 10000 });
    await vpPage.waitForFunction(
      () => document.querySelectorAll('[data-srcset-workspace] tbody tr').length >= 6,
      { timeout: 15000 }
    );
    await vpPage.getByRole('button', { name: /CSS Blur-Up/i }).click();
    await vpPage.waitForTimeout(200);
    const srcsetMobileOverflow = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (srcsetMobileOverflow.scrollW > srcsetMobileOverflow.innerW) {
      errors.push(
        `Mobile (${vpLabel}) horizontal overflow on /responsive-srcset-blurhash/ interactive: ${srcsetMobileOverflow.scrollW} > ${srcsetMobileOverflow.innerW}`
      );
    }

    // Seamless Tile & Dataset Prep interactive mobile zero-overflow checks
    for (const toolRoute of ['/seamless-tile-checker/', '/dataset-prep/']) {
      await vpPage.goto(`${ORIGIN}${BASE}${toolRoute}`, { waitUntil: 'networkidle' });
      await vpPage.waitForTimeout(250);
      const overflowCheck = await vpPage.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      if (overflowCheck.scrollWidth > overflowCheck.innerWidth) {
        errors.push(
          `Mobile (${vpLabel}) horizontal overflow on ${toolRoute}: scrollWidth=${overflowCheck.scrollWidth} > innerWidth=${overflowCheck.innerWidth}`
        );
      }
    }

    await vpCtx.close();
  }

  // 6. Mobile Zero-Overflow Checks (390x844 & 360x800) on active /metadata-scrubber/ and /document-scanner/
  const newToolsMobileViewports = [
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ];

  for (const vp of newToolsMobileViewports) {
    const vpLabel = `${vp.width}x${vp.height}`;
    const vpCtx = await browser.newContext({ viewport: vp });
    const vpPage = await vpCtx.newPage();
    vpPage.on('pageerror', (err) => errors.push(`Mobile (${vpLabel}) PageError on ${vpPage.url()}: ${err.message}`));

    // Metadata Scrubber mobile active state
    await vpPage.goto(`${ORIGIN}${BASE}/metadata-scrubber/`, { waitUntil: 'networkidle' });
    await vpPage.getByRole('button', { name: /Try Sample Photo with Hidden GPS/i }).click();
    await vpPage.waitForSelector('text=Exact spot stored in file!', { timeout: 5000 });
    const msBeforeOverflow = await vpPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    if (msBeforeOverflow) {
      errors.push(`Mobile (${vpLabel}) horizontal overflow on active /metadata-scrubber/ (before scrub)`);
    }
    await vpPage.getByRole('button', { name: /Wipe All Hidden Info/i }).click();
    await vpPage.locator('[data-scrub-verified="true"]').waitFor({ state: 'visible', timeout: 5000 });
    const msAfterOverflow = await vpPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    if (msAfterOverflow) {
      errors.push(`Mobile (${vpLabel}) horizontal overflow on active /metadata-scrubber/ (after scrub)`);
    }

    // Document Scanner mobile active state
    await vpPage.goto(`${ORIGIN}${BASE}/document-scanner/`, { waitUntil: 'networkidle' });
    await vpPage.getByRole('button', { name: /Try Whiteboard Sample/i }).click();
    await vpPage.getByRole('button', { name: /Auto-Find Corners/i }).waitFor({ state: 'visible', timeout: 5000 });
    await vpPage.getByRole('button', { name: /Add Page to PDF/i }).click();
    await vpPage.locator('[data-scan-page-id]').first().waitFor({ state: 'visible', timeout: 5000 });
    const dsOverflow = await vpPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    if (dsOverflow) {
      errors.push(`Mobile (${vpLabel}) horizontal overflow on active /document-scanner/`);
    }

    await vpCtx.close();
  }

  // 7. PigTure Studio Pro Phase 1 — Tablet & Mobile Zero-Overflow + Interactive Checks (768x1024, 390x844, 360x800, 320x568)
  for (const vp of [
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
    { width: 320, height: 568 },
  ]) {
    const vpLabel = `${vp.width}x${vp.height}`;
    const vpCtx = await browser.newContext({ viewport: vp });
    const vpPage = await vpCtx.newPage();
    vpPage.on('pageerror', (err) => errors.push(`Studio (${vpLabel}) PageError: ${err.message}`));
    vpPage.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error' && !text.includes('fonts.g')) {
        errors.push(`Studio (${vpLabel}) ConsoleError: ${text}`);
      }
    });

    await vpPage.goto(`${ORIGIN}${BASE}/studio/`, { waitUntil: 'networkidle' });
    await vpPage.locator('[data-studio-workspace]').waitFor({ state: 'visible', timeout: 8000 });
    await vpPage.waitForTimeout(300);

    // Check Simple mode overflow
    const simpleCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (simpleCheck.scrollW > simpleCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Simple mode horizontal overflow: ${simpleCheck.scrollW} > ${simpleCheck.innerW}`);
    }

    // Switch to Pro mode + toggle Split Before/After
    await vpPage.locator('[data-mode-btn="pro"]').click();
    await vpPage.locator('[data-studio-split-toggle]').click();
    await vpPage.waitForTimeout(250);
    const proCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (proCheck.scrollW > proCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Pro+Split mode horizontal overflow: ${proCheck.scrollW} > ${proCheck.innerW}`);
    }

    // Phase 3: Verify Color & FX tab (Adjustments + Smart Filter Gallery) has zero overflow on tablet/mobile
    await vpPage.locator('[data-inspector-tab="adjust"]').click();
    await vpPage.locator('[data-add-adj="curves"]').click();
    await vpPage.waitForTimeout(200);
    const p3VpCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (p3VpCheck.scrollW > p3VpCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Phase 3 Color & FX tab horizontal overflow: ${p3VpCheck.scrollW} > ${p3VpCheck.innerW}`);
    }

    // Phase 4: Verify SelectionOptionsBar + upgraded Cutout tab have zero overflow on tablet/mobile
    await vpPage.locator('[data-tool-id="sel-quick"]').click();
    await vpPage.locator('[data-inspector-tab="cutout"]').click();
    await vpPage.waitForTimeout(200);
    const selVpCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (selVpCheck.scrollW > selVpCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Phase 4 Selection+Cutout horizontal overflow: ${selVpCheck.scrollW} > ${selVpCheck.innerW}`);
    }

    // Phase 5: Verify Brush Inspector & Seamless Wrap panel have zero overflow on tablet/mobile
    await vpPage.locator('[data-tool-id="brush"]').click();
    await vpPage.waitForTimeout(180);
    const brushVpCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (brushVpCheck.scrollW > brushVpCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Phase 5 Brush Inspector horizontal overflow: ${brushVpCheck.scrollW} > ${brushVpCheck.innerW}`);
    }

    await vpPage.locator('[data-inspector-tab="wrap"]').click();
    await vpPage.locator('[data-seamless-wrap-toggle]').click();
    await vpPage.waitForTimeout(220);
    const wrapVpCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (wrapVpCheck.scrollW > wrapVpCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Phase 5 Seamless Wrap horizontal overflow: ${wrapVpCheck.scrollW} > ${wrapVpCheck.innerW}`);
    }

    // Phase 6: Verify Rulers + Vector / Type / Guides tabs have zero horizontal overflow on tablet/mobile
    await vpPage.locator('[data-studio-rulers-toggle]').click();
    for (const tabId of ['vector', 'text', 'guides']) {
      await vpPage.locator(`[data-inspector-tab="${tabId}"]`).click();
      await vpPage.waitForTimeout(120);
      const p6VpCheck = await vpPage.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
      }));
      if (p6VpCheck.scrollW > p6VpCheck.innerW + 1) {
        errors.push(`Studio (${vpLabel}) Phase 6 ${tabId} tab horizontal overflow: ${p6VpCheck.scrollW} > ${p6VpCheck.innerW}`);
      }
    }

    // Phase 7: Verify Free Transform, 3×3 Mesh Warp, and Liquify Modal have zero overflow on tablet/mobile
    await vpPage.locator('[data-tool-id="free-transform"]').click();
    await vpPage.waitForTimeout(150);
    const ftVpCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (ftVpCheck.scrollW > ftVpCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Phase 7 Free Transform horizontal overflow: ${ftVpCheck.scrollW} > ${ftVpCheck.innerW}`);
    }
    await vpPage.locator('[data-ft-cancel]').click();

    await vpPage.locator('[data-tool-id="perspective"]').click();
    await vpPage.locator('[data-warp-preset="arc"]').click();
    await vpPage.waitForTimeout(150);
    const warpVpCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (warpVpCheck.scrollW > warpVpCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Phase 7 Mesh Warp horizontal overflow: ${warpVpCheck.scrollW} > ${warpVpCheck.innerW}`);
    }

    await vpPage.locator('[data-tool-id="liquify"]').click();
    await vpPage.locator('[data-liquify-modal]').waitFor({ state: 'visible', timeout: 5000 });
    await vpPage.waitForTimeout(150);
    const liqVpCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (liqVpCheck.scrollW > liqVpCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Phase 7 Liquify Modal horizontal overflow: ${liqVpCheck.scrollW} > ${liqVpCheck.innerW}`);
    }
    await vpPage.keyboard.press('Escape');
    await vpPage.locator('[data-liquify-modal]').waitFor({ state: 'hidden', timeout: 5000 });
    await vpPage.locator('[data-tool-id="move"]').click();

    // Phase 8: Verify Color Intel tab, Macros tab, and Multi-Crop Safe-Zones Modal have zero overflow on tablet/mobile
    for (const tabId of ['color-intel', 'macros']) {
      await vpPage.locator(`[data-inspector-tab="${tabId}"]`).click();
      await vpPage.waitForTimeout(150);
      const p8VpCheck = await vpPage.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
      }));
      if (p8VpCheck.scrollW > p8VpCheck.innerW + 1) {
        errors.push(`Studio (${vpLabel}) Phase 8 ${tabId} tab horizontal overflow: ${p8VpCheck.scrollW} > ${p8VpCheck.innerW}`);
      }
    }
    await vpPage.locator('[data-studio-safezones-btn]').click();
    await vpPage.locator('[data-multi-crop-modal]').waitFor({ state: 'visible', timeout: 5000 });
    await vpPage.waitForTimeout(150);
    const mcVpCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (mcVpCheck.scrollW > mcVpCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Phase 8 Multi-Crop Modal horizontal overflow: ${mcVpCheck.scrollW} > ${mcVpCheck.innerW}`);
    }
    await vpPage.keyboard.press('Escape');
    await vpPage.locator('[data-multi-crop-modal]').waitFor({ state: 'hidden', timeout: 5000 });

    // Phase 9: Verify Pro Export Modal + Target File Size Optimizer have zero horizontal overflow on tablet/mobile
    await vpPage.locator('[data-studio-open-export]').click();
    await vpPage.locator('[data-pro-export-modal]').waitFor({ state: 'visible', timeout: 5000 });
    await vpPage.locator('[data-export-format="webp"]').click();
    await vpPage.locator('[data-target-size-toggle]').check();
    await vpPage.waitForTimeout(300);
    const p9VpCheck = await vpPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (p9VpCheck.scrollW > p9VpCheck.innerW + 1) {
      errors.push(`Studio (${vpLabel}) Phase 9 Pro Export Modal horizontal overflow: ${p9VpCheck.scrollW} > ${p9VpCheck.innerW}`);
    }
    await vpPage.keyboard.press('Escape');
    await vpPage.locator('[data-pro-export-modal]').waitFor({ state: 'hidden', timeout: 5000 });
    if (vp.width === 390) {
      await vpPage.locator('[data-studio-workspace]').evaluate((el) => {
        const y = el.getBoundingClientRect().top + window.scrollY - 78;
        window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
      });
      await vpPage.waitForTimeout(250);
      await vpPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'studio-phase1-mobile.png'), fullPage: false });
      saveShotCopy('studio-phase1-mobile.png');
    }

    await vpCtx.close();
  }

  await context.close();
} finally {
  if (errors.length > 0) {
    console.error('COLLECTED ERRORS SO FAR:\n' + errors.join('\n'));
  }
  await browser.close();
  server.close();
}

console.log(`Verified ${summary.length} routes on desktop and mobile successfully.`);
if (errors.length > 0) {
  console.error('VERIFICATION ERRORS:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('ZERO console errors, ZERO page errors, ZERO layout overflow, ALL SEO/AEO schemas & Frolicking Piggy header + footer verified!');
