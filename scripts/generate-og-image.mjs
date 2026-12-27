import { chromium } from 'playwright-core';
import path from 'node:path';

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px; height: 630px;
    background: #FFF0F6;
    background-image: radial-gradient(rgba(255,133,179,0.32) 3px, transparent 3px);
    background-size: 32px 32px;
    font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    display: flex; align-items: center; justify-content: center;
    padding: 40px;
  }
  .card {
    width: 100%; height: 100%;
    background: #FFF9F2;
    border: 8px solid #3B1F16;
    border-radius: 36px;
    box-shadow: 14px 14px 0 #3B1F16;
    display: flex; align-items: center; justify-content: space-between;
    padding: 48px 56px;
    gap: 36px;
  }
  .left { flex: 1; }
  .pill {
    display: inline-block;
    background: #DCFCE7;
    border: 4px solid #3B1F16;
    border-radius: 999px;
    padding: 8px 20px;
    font-weight: 900; font-size: 20px; color: #14532D;
    box-shadow: 4px 4px 0 #3B1F16;
    margin-bottom: 22px;
  }
  h1 {
    font-size: 74px; line-height: 1.05; font-weight: 900; color: #3B1F16;
    letter-spacing: -0.02em;
  }
  h1 span { color: #FF5470; }
  p {
    margin-top: 20px; font-size: 26px; font-weight: 700; color: #5C3629; line-height: 1.35;
  }
  .tags { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; }
  .tag {
    background: #FFD23F; border: 3.5px solid #3B1F16; border-radius: 14px;
    padding: 8px 16px; font-weight: 900; font-size: 19px; color: #3B1F16;
    box-shadow: 3px 3px 0 #3B1F16;
  }
  .tag.pink { background: #FFB8D9; }
  .tag.sky { background: #38BDF8; }
  .tag.green { background: #57CC99; }
</style>
</head>
<body>
  <div class="card">
    <div class="left">
      <div class="pill">100% Client-Side • Zero Server Uploads</div>
      <h1>PigTure <span>Perfect</span></h1>
      <p>16 free pro image editing tools &amp; non-destructive layer studio — running completely locally in your browser.</p>
      <div class="tags">
        <span class="tag">Layered PSD Studio</span>
        <span class="tag pink">Lanczos-3 Resize</span>
        <span class="tag sky">3D LUTs &amp; RAW</span>
        <span class="tag green">AI BG &amp; Inpaint</span>
      </div>
    </div>
    <svg width="310" height="310" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
      <circle cx="100" cy="106" r="82" fill="#FFE4F0" stroke="#3B1F16" stroke-width="5" stroke-dasharray="9 7"/>
      <ellipse cx="100" cy="146" rx="52" ry="34" fill="#FFB8D9" stroke="#3B1F16" stroke-width="4.5"/>
      <path d="M52 72 C32 42, 62 30, 82 54 Z" fill="#FF85B3" stroke="#3B1F16" stroke-width="4.5" stroke-linejoin="round"/>
      <path d="M148 72 C168 42, 138 30, 118 54 Z" fill="#FF85B3" stroke="#3B1F16" stroke-width="4.5" stroke-linejoin="round"/>
      <circle cx="100" cy="94" r="49" fill="#FFB8D9" stroke="#3B1F16" stroke-width="4.5"/>
      <ellipse cx="96" cy="48" rx="38" ry="14" transform="rotate(-12 96 48)" fill="#FF5470" stroke="#3B1F16" stroke-width="4"/>
      <circle cx="80" cy="84" r="7" fill="#3B1F16"/><circle cx="120" cy="84" r="7" fill="#3B1F16"/>
      <circle cx="82.5" cy="81.5" r="2.5" fill="#FFF"/><circle cx="122.5" cy="81.5" r="2.5" fill="#FFF"/>
      <ellipse cx="100" cy="106" rx="22" ry="15.5" fill="#FF85B3" stroke="#3B1F16" stroke-width="4"/>
      <ellipse cx="92" cy="106" rx="4.2" ry="6.2" fill="#3B1F16"/>
      <ellipse cx="108" cy="106" rx="4.2" ry="6.2" fill="#3B1F16"/>
      <path d="M90 125 Q100 134 110 125" stroke="#3B1F16" stroke-width="3.5" stroke-linecap="round" fill="none"/>
      <ellipse cx="44" cy="146" rx="20" ry="14" transform="rotate(-14 44 146)" fill="#FFF9F2" stroke="#3B1F16" stroke-width="3.5"/>
      <circle cx="36" cy="142" r="3.8" fill="#FF5470"/><circle cx="46" cy="139" r="3.8" fill="#FFD23F"/><circle cx="54" cy="146" r="3.8" fill="#38BDF8"/>
    </svg>
  </div>
</body>
</html>`;

const browser = await chromium.launch({ executablePath: '/usr/local/bin/google-chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'load' });
await page.screenshot({ path: path.resolve('public/og-image.png'), type: 'png' });
await browser.close();
console.log('Generated public/og-image.png');
