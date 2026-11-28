// Generates the Chrome Web Store small promo tile (440×280) in store/promo-tile-440x280.png.
// Run: SCREENSHOTS=1 npx playwright test tests/store-promo.spec.js
// Pure HTML, no YouTube needed. The PNG is then flattened to 24-bit (no alpha) with sips.
const { test } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'store', 'promo-tile-440x280.png');

test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to regenerate the promo tile');

test('small promo tile', async ({ page }) => {
    const icon = fs.readFileSync(path.join(ROOT, 'icons', 'icon128.png')).toString('base64');
    await page.setViewportSize({ width: 440, height: 280 });
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
        * { box-sizing: border-box; margin: 0; }
        body { width: 440px; height: 280px; overflow: hidden;
               font-family: "Roboto", "Segoe UI", Arial, sans-serif;
               /* Same brand orange as the screenshots (from icons/icon128.png). */
               background: linear-gradient(160deg, #c93a0c 0%, #ff5419 55%, #ff7f4f 100%);
               color: #fff; padding: 30px 32px; }
        .head { display: flex; align-items: center; gap: 16px; }
        .head img { width: 72px; height: 72px; background: #fff; border-radius: 18px; padding: 8px;
                    box-shadow: 0 6px 16px rgba(90, 28, 6, 0.3); }
        .name { font-size: 27px; font-weight: 700; line-height: 1.1; letter-spacing: -0.3px;
                text-shadow: 0 1px 3px rgba(90, 28, 6, 0.35); }
        .tag { font-size: 15px; opacity: 0.95; margin-top: 5px; }
        .box { margin-top: 26px; background: #fff; border-radius: 12px; padding: 12px 14px;
               box-shadow: 0 10px 24px rgba(90, 28, 6, 0.3); color: #0f0f0f; }
        .input { display: flex; align-items: center; gap: 10px; border-bottom: 2px solid #ff5419;
                 padding-bottom: 7px; font-size: 16px; }
        .input svg { flex: none; }
        .caret { display: inline-block; width: 2px; height: 18px; background: #0f0f0f; vertical-align: -3px; margin-left: 1px; }
        .btn { margin-left: auto; font-size: 12px; font-weight: 600; color: #c93a0c;
               border: 1.5px solid #ff7f4f; border-radius: 14px; padding: 3px 10px; }
        .result { font-size: 14px; margin-top: 9px; line-height: 1.4; color: #333; }
        mark { background: #ffe08a; color: #0f0f0f; border-radius: 3px; padding: 0 2px; }
        .count { font-size: 12px; color: #606060; margin-top: 4px; }
    </style></head><body>
        <div class="head">
            <img src="data:image/png;base64,${icon}">
            <div><div class="name">Comment Search<br>for YouTube</div>
            <div class="tag">Search, filter &amp; export comments</div></div>
        </div>
        <div class="box">
            <div class="input">
                <svg width="18" height="18" viewBox="0 0 24 24"><circle cx="10" cy="10" r="6.5" fill="none" stroke="#606060" stroke-width="2.4"/><path d="M15 15l6 6" stroke="#606060" stroke-width="2.4" stroke-linecap="round"/></svg>
                <span>recipe<span class="caret"></span></span>
                <span class="btn">Export CSV</span>
            </div>
            <div class="result">Where can I find the full <mark>recipe</mark>? This looks amazing!</div>
            <div class="count">Found 12 matching comments</div>
        </div>
    </body></html>`);
    await page.waitForTimeout(200);
    await page.screenshot({ path: OUT, scale: 'css' });
    // Flatten to 24-bit RGB: PNG → JPEG (drops alpha) → PNG.
    const tmp = OUT.replace(/\.png$/, '.tmp.jpg');
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '100', OUT, '--out', tmp], { stdio: 'ignore' });
    execFileSync('sips', ['-s', 'format', 'png', tmp, '--out', OUT], { stdio: 'ignore' });
    fs.unlinkSync(tmp);
});
