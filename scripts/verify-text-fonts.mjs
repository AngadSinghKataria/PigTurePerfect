import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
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
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(4331, '127.0.0.1', resolve));
const ORIGIN = 'http://127.0.0.1:4331';

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
});

const errors = [];

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function setRangeValue(page, selector, value) {
  await page.locator(selector).evaluate((el, val) => {
    const input = el;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, String(val));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await page.waitForTimeout(80);
}

async function readCanvasState(page) {
  return page.locator('[data-testid="text-overlay-canvas"]').evaluate((el) => ({
    mode: el.dataset.boxMode,
    boxWidth: Number(el.dataset.boxWidth),
    boxHeight: Number(el.dataset.boxHeight),
    boxX: Number(el.dataset.boxX),
    boxY: Number(el.dataset.boxY),
    textOffsetX: Number(el.dataset.textOffsetX),
    textOffsetY: Number(el.dataset.textOffsetY),
    fontSize: Number(el.dataset.fontSize),
    canvasWidth: el.width,
    canvasHeight: el.height,
  }));
}

async function canvasPointToViewport(page, canvasX, canvasY) {
  return page.locator('[data-testid="text-overlay-canvas"]').evaluate(
    (el, pt) => {
      const rect = el.getBoundingClientRect();
      return {
        x: rect.left + (pt.canvasX / el.width) * rect.width,
        y: rect.top + (pt.canvasY / el.height) * rect.height,
      };
    },
    { canvasX, canvasY }
  );
}

async function dragOnCanvas(page, fromCanvas, toCanvas) {
  const from = await canvasPointToViewport(page, fromCanvas.x, fromCanvas.y);
  const to = await canvasPointToViewport(page, toCanvas.x, toCanvas.y);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(120);
}

function saveShot(filename) {
  fs.copyFileSync(path.join(ARTIFACTS_DIR, filename), path.join(STORE_MEDIA_DIR, filename));
}

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  const page = await context.newPage();

  page.on('pageerror', (err) => errors.push(`Desktop PageError: ${err.message}`));
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error' && !text.includes('fonts.g')) {
      errors.push(`Desktop ConsoleError: ${text}`);
    }
  });
  page.on('response', (resp) => {
    if (resp.url().startsWith(ORIGIN) && resp.status() >= 400) {
      errors.push(`HTTP ${resp.status()} on ${resp.url()}`);
    }
  });

  await page.goto(`${ORIGIN}${BASE}/text-fonts/`, { waitUntil: 'networkidle' });
  await page.locator('[data-testid="text-overlay-canvas"]').waitFor({ state: 'visible' });
  await page.waitForTimeout(250);

  // 1. Verify Speech Bubble size does NOT change when font size changes
  const initial = await readCanvasState(page);
  assert(initial.mode === 'speech', `Expected speech mode, got ${initial.mode}`);

  for (const fsVal of [24, 84, 38]) {
    await setRangeValue(page, '[data-testid="font-size-slider"]', fsVal);
    const afterFont = await readCanvasState(page);
    assert(afterFont.fontSize === fsVal, `Expected fontSize ${fsVal}, got ${afterFont.fontSize}`);
    assert(
      afterFont.boxWidth === initial.boxWidth && afterFont.boxHeight === initial.boxHeight,
      `Font size change to ${fsVal} resized bubble from ${initial.boxWidth}x${initial.boxHeight} to ${afterFont.boxWidth}x${afterFont.boxHeight}`
    );
  }
  console.log('✓ Speech bubble size stayed 100% unchanged across font size changes (24 -> 84 -> 38px).');

  // 2. Resize bubble independently via sliders
  await setRangeValue(page, '[data-testid="box-width-slider"]', 600);
  await setRangeValue(page, '[data-testid="box-height-slider"]', 240);
  const afterSliderResize = await readCanvasState(page);
  assert(afterSliderResize.boxWidth === 600, `Expected boxWidth 600, got ${afterSliderResize.boxWidth}`);
  assert(afterSliderResize.boxHeight === 240, `Expected boxHeight 240, got ${afterSliderResize.boxHeight}`);
  assert(afterSliderResize.fontSize === 38, `Font size should remain 38, got ${afterSliderResize.fontSize}`);
  console.log('✓ Box Width & Height sliders resized speech bubble independently (600x240).');

  // 3. Resize bubble via on-canvas SE corner resize handle
  await page.locator('[data-testid="text-overlay-canvas"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  const seX = afterSliderResize.boxX + afterSliderResize.boxWidth / 2;
  const seY = afterSliderResize.boxY + afterSliderResize.boxHeight / 2;
  await dragOnCanvas(page, { x: seX, y: seY }, { x: seX + 80, y: seY + 45 });
  const afterHandleResize = await readCanvasState(page);
  assert(
    afterHandleResize.boxWidth > afterSliderResize.boxWidth + 40,
    `Expected SE drag to grow boxWidth past ${afterSliderResize.boxWidth + 40}, got ${afterHandleResize.boxWidth}`
  );
  assert(
    afterHandleResize.boxHeight > afterSliderResize.boxHeight + 20,
    `Expected SE drag to grow boxHeight past ${afterSliderResize.boxHeight + 20}, got ${afterHandleResize.boxHeight}`
  );
  assert(afterHandleResize.fontSize === 38, 'Handle resize must not alter fontSize');
  console.log(
    `✓ On-canvas SE resize handle grew bubble to ${afterHandleResize.boxWidth}x${afterHandleResize.boxHeight} without changing font size.`
  );

  // 4. Move text inside the speech bubble via direct canvas drag
  const textStartX = afterHandleResize.boxX + afterHandleResize.textOffsetX;
  const textStartY = afterHandleResize.boxY + afterHandleResize.textOffsetY;
  await dragOnCanvas(
    page,
    { x: textStartX, y: textStartY },
    { x: textStartX - 65, y: textStartY - 35 }
  );
  const afterTextDrag = await readCanvasState(page);
  assert(
    afterTextDrag.boxX === afterHandleResize.boxX && afterTextDrag.boxY === afterHandleResize.boxY,
    `Dragging text must NOT move box (${afterHandleResize.boxX},${afterHandleResize.boxY}) -> (${afterTextDrag.boxX},${afterTextDrag.boxY})`
  );
  assert(
    afterTextDrag.textOffsetX < -20 && afterTextDrag.textOffsetY < -10,
    `Expected text offset to move up-left, got (${afterTextDrag.textOffsetX}, ${afterTextDrag.textOffsetY})`
  );
  console.log(
    `✓ Direct canvas text drag moved text to offset (${afterTextDrag.textOffsetX}, ${afterTextDrag.textOffsetY}) while box stayed at (${afterTextDrag.boxX}, ${afterTextDrag.boxY}).`
  );

  // 5. Fine-tune text offset via sliders & capture Screenshot #1 (Speech Bubble Resize + Moved Text)
  await setRangeValue(page, '[data-testid="font-size-slider"]', 44);
  await setRangeValue(page, '[data-testid="text-offset-x-slider"]', 45);
  await setRangeValue(page, '[data-testid="text-offset-y-slider"]', -28);
  const afterOffsetSliders = await readCanvasState(page);
  assert(
    afterOffsetSliders.textOffsetX > 20 && afterOffsetSliders.textOffsetY < -15,
    `Expected offset sliders to shift text, got (${afterOffsetSliders.textOffsetX}, ${afterOffsetSliders.textOffsetY})`
  );
  assert(
    afterOffsetSliders.boxX === afterHandleResize.boxX && afterOffsetSliders.boxY === afterHandleResize.boxY,
    'Offset sliders must not move the box'
  );

  await page.evaluate(() => window.scrollTo(0, 420));
  await page.waitForTimeout(200);
  await page.screenshot({
    path: path.join(ARTIFACTS_DIR, 'text-fonts-bubble-resize.png'),
    fullPage: false,
  });
  saveShot('text-fonts-bubble-resize.png');
  console.log('✓ Captured text-fonts-bubble-resize.png');

  // 6. Drag the box body/border and verify box + text move together with preserved inner offset
  const boxGrabX = afterOffsetSliders.boxX - afterOffsetSliders.boxWidth / 2 + 28;
  const boxGrabY = afterOffsetSliders.boxY + afterOffsetSliders.boxHeight / 2 - 28;
  await dragOnCanvas(page, { x: boxGrabX, y: boxGrabY }, { x: boxGrabX + 55, y: boxGrabY - 35 });
  const afterBoxDrag = await readCanvasState(page);
  assert(
    afterBoxDrag.boxX > afterOffsetSliders.boxX + 25 && afterBoxDrag.boxY < afterOffsetSliders.boxY - 15,
    `Expected box to move right/up from (${afterOffsetSliders.boxX},${afterOffsetSliders.boxY}) -> (${afterBoxDrag.boxX},${afterBoxDrag.boxY})`
  );
  assert(
    afterBoxDrag.textOffsetX === afterOffsetSliders.textOffsetX &&
      afterBoxDrag.textOffsetY === afterOffsetSliders.textOffsetY,
    `Inner text offset must stay preserved when dragging box: expected (${afterOffsetSliders.textOffsetX},${afterOffsetSliders.textOffsetY}), got (${afterBoxDrag.textOffsetX},${afterBoxDrag.textOffsetY})`
  );
  console.log(
    `✓ Dragging box moved box to (${afterBoxDrag.boxX}, ${afterBoxDrag.boxY}) while preserving inner text offset (${afterBoxDrag.textOffsetX}, ${afterBoxDrag.textOffsetY}).`
  );

  // 7. Switch to Custom Dialog Box -> RPG / Game Box with Speaker Name Tag + custom styling
  await page.locator('[data-testid="box-mode-custom"]').click();
  await page.locator('[data-testid="preset-rpg-dialog"]').click();
  await page.locator('[data-testid="speaker-name-input"]').fill('Captain Piggy');
  await setRangeValue(page, '[data-testid="box-roundness-slider"]', 24);
  await setRangeValue(page, '[data-testid="box-opacity-slider"]', 95);
  await page.locator('[data-testid="center-box-btn"]').click();
  await setRangeValue(page, '[data-testid="box-width-slider"]', 680);
  await setRangeValue(page, '[data-testid="box-height-slider"]', 220);
  await setRangeValue(page, '[data-testid="text-offset-x-slider"]', -24);
  await setRangeValue(page, '[data-testid="text-offset-y-slider"]', 14);
  await page.waitForTimeout(200);

  await page.evaluate(() => window.scrollTo(0, 620));
  await page.waitForTimeout(200);
  await page.screenshot({
    path: path.join(ARTIFACTS_DIR, 'text-fonts-custom-dialog.png'),
    fullPage: false,
  });
  saveShot('text-fonts-custom-dialog.png');
  console.log('✓ Captured text-fonts-custom-dialog.png (Custom RPG Dialog Box with Speaker Name Tag)');

  // 8. Test uploading a custom PNG dialog box frame image
  const customPngDataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 180;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 400, 180);
    ctx.fillStyle = 'rgba(255, 240, 246, 0.92)';
    ctx.strokeStyle = '#FF5470';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.roundRect(10, 10, 380, 160, 28);
    ctx.fill();
    ctx.stroke();
    return c.toDataURL('image/png');
  });
  const tmpFramePath = path.join(os.tmpdir(), 'custom-dialog-frame.png');
  fs.writeFileSync(tmpFramePath, Buffer.from(customPngDataUrl.split(',')[1], 'base64'));

  await page.locator('[data-testid="custom-submode-image"]').click();
  await page.locator('[data-testid="custom-box-image-input"]').setInputFiles(tmpFramePath);
  await page.locator('[data-testid="custom-box-image-name"]').waitFor({ state: 'visible' });
  const loadedName = await page.locator('[data-testid="custom-box-image-name"]').textContent();
  assert(
    loadedName && loadedName.includes('custom-dialog-frame.png'),
    `Expected uploaded custom frame name, got: ${loadedName}`
  );
  console.log('✓ Uploaded custom PNG dialog box frame cleanly.');

  // 9. Test Export PNG download produces valid non-empty PNG
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-testid="export-overlay-btn"]').click(),
  ]);
  const dlPath = await download.path();
  assert(dlPath, 'Expected valid download path');
  const dlBuf = fs.readFileSync(dlPath);
  assert(dlBuf.byteLength > 2000, `Exported PNG too small: ${dlBuf.byteLength} bytes`);
  assert(
    dlBuf[0] === 0x89 && dlBuf[1] === 0x50 && dlBuf[2] === 0x4e && dlBuf[3] === 0x47,
    'Exported file does not have PNG magic header'
  );
  console.log(`✓ Exported valid PNG (${dlBuf.byteLength} bytes) cleanly.`);

  // Remove custom image and confirm clean removal
  await page.locator('[data-testid="remove-custom-box-image-btn"]').click();
  await page.waitForTimeout(100);
  const nameCount = await page.locator('[data-testid="custom-box-image-name"]').count();
  assert(nameCount === 0, 'Expected custom box image badge to disappear after removal');
  console.log('✓ Removed custom box image cleanly.');

  await context.close();

  // 10. Mobile Viewport Verification (390x844)
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mPage = await mobileCtx.newPage();
  mPage.on('pageerror', (err) => errors.push(`Mobile PageError: ${err.message}`));
  mPage.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error' && !text.includes('fonts.g')) {
      errors.push(`Mobile ConsoleError: ${text}`);
    }
  });
  await mPage.goto(`${ORIGIN}${BASE}/text-fonts/`, { waitUntil: 'networkidle' });
  await mPage.locator('[data-testid="text-overlay-canvas"]').waitFor({ state: 'visible' });

  const mobileOverflow = await mPage.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 2
  );
  assert(!mobileOverflow, 'Mobile /text-fonts/ page has horizontal overflow');

  // Verify independent font size vs box size + drag mode toggles on mobile
  const mInit = await readCanvasState(mPage);
  await setRangeValue(mPage, '[data-testid="font-size-slider"]', 30);
  const mAfterFont = await readCanvasState(mPage);
  assert(
    mAfterFont.boxWidth === mInit.boxWidth && mAfterFont.boxHeight === mInit.boxHeight,
    'Mobile: font size change must not resize speech bubble'
  );
  await mPage.locator('[data-testid="drag-mode-text"]').click();
  await mPage.locator('[data-testid="drag-mode-box"]').click();
  await mPage.locator('[data-testid="box-mode-custom"]').click();
  await mPage.waitForTimeout(100);
  console.log('✓ Mobile (390x844) checks passed with zero horizontal overflow.');
  await mobileCtx.close();
} finally {
  await browser.close();
  server.close();
}

if (errors.length > 0) {
  console.error('E2E ERRORS:\n' + errors.join('\n'));
  process.exit(1);
}

console.log('ALL Text & Fonts E2E checks passed with ZERO console or page errors!');
