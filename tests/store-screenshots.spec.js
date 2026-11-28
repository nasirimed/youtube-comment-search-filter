// Generates the Chrome Web Store screenshots (1280×800) in store/screenshots/.
// Run: SCREENSHOTS=1 npx playwright test tests/store-screenshots.spec.js
//
// Uses the real extension on live YouTube. Other people's names and profile
// pictures are blurred; comment text stays readable. Each image shows one benefit.
const { test, expect, chromium } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const EXT = path.resolve(__dirname, '..');
const OUT = path.resolve(__dirname, '..', 'store', 'screenshots');
const ZOO_URL = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const LIGHT = 'f6=80000&hl=en';
const DARK = 'f6=400&hl=en';

test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to regenerate store screenshots');
test.describe.configure({ mode: 'serial', timeout: 240000 });

let context;
let page;
let composer;

// Blur other users' identities. .ytcs-keep marks a thread whose author may stay visible.
const BLUR_CSS = `
    ytd-comment-thread-renderer #author-thumbnail,
    ytd-comment-thread-renderer #creator-heart img,
    ytd-comment-thread-renderer #author-text,
    ytd-comment-thread-renderer ytd-author-comment-badge-renderer,
    ytd-comment-thread-renderer #header-author yt-formatted-string,
    ytd-comment-simplebox-renderer #author-thumbnail { filter: blur(7px) !important; }
    .ytcs-keep > #comment-container #author-thumbnail,
    .ytcs-keep > #comment-container #author-text,
    .ytcs-keep > #comment-container #header-author yt-formatted-string,
    .ytcs-keep > #comment-container ytd-author-comment-badge-renderer { filter: none !important; }
    /* The "Add a comment" row isn't part of any benefit; hide it to save space. */
    ytd-comments ytd-comment-simplebox-renderer,
    ytd-comments-header-renderer #simple-box { display: none !important; }
`;

test.beforeAll(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    context = await chromium.launchPersistentContext('', {
        channel: 'chromium',
        headless: true,
        locale: 'en-US',
        viewport: { width: 1280, height: 900 },
        deviceScaleFactor: 2,
        acceptDownloads: true,
        args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    });
    page = context.pages()[0] || await context.newPage();
    composer = await context.newPage();
    await composer.setViewportSize({ width: 1280, height: 800 });
});

test.afterAll(async () => {
    await context?.close();
});

async function openVideo(url, theme = LIGHT) {
    await context.addCookies([{ name: 'PREF', value: theme, domain: '.youtube.com', path: '/' }]);
    await page.bringToFront();
    await page.goto(url);
    const box = page.locator('.yt-comment-search-container');
    for (let i = 0; i < 30 && !(await box.isVisible()); i++) {
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(700);
    }
    await expect(box).toBeVisible();
    for (let i = 0; i < 30 && (await page.locator('ytd-comment-thread-renderer').count()) < 40; i++) {
        await page.mouse.wheel(0, 900);
        await page.waitForTimeout(600);
    }
    await page.addStyleTag({ content: BLUR_CSS });
}

async function search(q) {
    await page.locator('.yt-comment-search-input').fill(q);
    await page.locator('.yt-comment-search-input').press('Enter');
    await page.waitForTimeout(800);
}

// Screenshot of the comments column, starting at the comment-count header.
async function cropComments(height = 440, from = 'ytd-comments-header-renderer') {
    await page.evaluate(sel => {
        const start = document.querySelector(sel);
        window.scrollBy(0, start.getBoundingClientRect().top - 70);
    }, from);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(700);
    const box = await page.evaluate(sel => {
        const r = document.querySelector('ytd-comments#comments').getBoundingClientRect();
        const h = document.querySelector(sel).getBoundingClientRect();
        return { x: Math.max(0, r.left - 12), y: h.top - 12, width: Math.min(r.width + 24, 880) };
    }, from);
    const png = await page.screenshot({ clip: { ...box, height } });
    return `data:image/png;base64,${png.toString('base64')}`;
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

async function compose(file, title, subtitle, cardHtml) {
    await composer.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
        * { box-sizing: border-box; }
        body { margin: 0; width: 1280px; height: 800px; overflow: hidden;
               font-family: "Roboto", "Segoe UI", Arial, sans-serif;
               /* Brand orange from icons/icon128.png (#ff5419, #ff7f4f), deepened where the captions sit. */
               background: linear-gradient(160deg, #c93a0c 0%, #ff5419 50%, #ff7f4f 100%);
               display: flex; flex-direction: column; align-items: center; }
        .caption { color: #fff; text-align: center; padding: 46px 80px 30px; text-shadow: 0 1px 3px rgba(90, 28, 6, 0.35); }
        .title { font-size: 46px; font-weight: 700; letter-spacing: -0.5px; }
        .subtitle { font-size: 22px; opacity: 0.92; margin-top: 12px; }
        .card { width: 1120px; height: 560px; border-radius: 18px; overflow: hidden; background: #fff;
                box-shadow: 0 24px 60px rgba(90, 28, 6, 0.35); }
        .card > img { width: 100%; height: 100%; object-fit: cover; object-position: top left; display: block; }
        table { border-collapse: collapse; width: 100%; font-size: 15px; color: #0f0f0f; }
        th, td { border: 1px solid #e2e8f0; padding: 9px 12px; text-align: left; vertical-align: top; }
        th { background: #f1f5f9; font-weight: 600; }
        td.blur { filter: blur(5px); }
        .file { font: 600 15px "Roboto", Arial; color: #334155; padding: 14px 16px 10px; display: flex; gap: 10px; align-items: center; }
        .file span { background: #16a34a; color: #fff; font-size: 12px; padding: 2px 8px; border-radius: 4px; }
    </style></head><body>
        <div class="caption"><div class="title">${escapeHtml(title)}</div>
        <div class="subtitle">${escapeHtml(subtitle)}</div></div>
        <div class="card">${cardHtml}</div>
    </body></html>`);
    await composer.waitForTimeout(300);
    // scale: 'css' keeps the file at exactly 1280×800, as the Web Store requires.
    await composer.screenshot({ path: path.join(OUT, file), scale: 'css' });
}

test('1-search', async () => {
    await openVideo(ZOO_URL);
    await search('first');
    const img = await cropComments();
    await compose('1-search.png', 'Find any comment instantly',
        'Type a word: only matching comments stay, with every match highlighted.',
        `<img src="${img}">`);
});

test('2-author', async () => {
    await search('@SanDiegoZoo');
    // The channel's own name is public; everyone else stays blurred.
    await page.evaluate(() => {
        const t = [...document.querySelectorAll('ytd-comment-thread-renderer')]
            .find(t => t.style.display !== 'none' && /SanDiegoZoo/i.test(t.querySelector('#author-text')?.textContent || ''));
        t?.classList.add('ytcs-keep');
    });
    const img = await cropComments();
    await compose('2-author.png', 'Search by author',
        'Find everything a person or channel wrote: just type their @handle.',
        `<img src="${img}">`);
});

test('3-export', async () => {
    await page.evaluate(() => document.querySelectorAll('.ytcs-keep').forEach(t => t.classList.remove('ytcs-keep')));
    await search('first');
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('.yt-comment-export-button').click(),
    ]);
    const file = path.join(OUT, '..', 'export-sample.csv');
    await download.saveAs(file);
    const lines = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split('\r\n').filter(Boolean);
    fs.unlinkSync(file);
    const parse = line => (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || [])
        .map(c => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')).slice(0, 7);
    const rows = lines.slice(1, 7).map(parse);
    const top = await cropComments(130, '.yt-comment-search-container');
    const table = `<div class="file">${escapeHtml(download.suggestedFilename())}<span>CSV</span></div>
        <table><tr><th>type</th><th>author</th><th>text</th><th>likes</th><th>published</th></tr>
        ${rows.map(r => `<tr><td>${escapeHtml(r[0])}</td>
            <td class="${/SanDiegoZoo|@jawed/i.test(r[1]) ? '' : 'blur'}">${escapeHtml(r[1].replace(/^'/, ''))}</td>
            <td>${escapeHtml(r[2].slice(0, 90))}${r[2].length > 90 ? '…' : ''}</td>
            <td>${escapeHtml(r[3])}</td><td>${escapeHtml(r[4])}</td></tr>`).join('')}
        </table>`;
    await compose('3-export.png', 'Export comments to CSV',
        'Save all loaded comments, or just your search results, for Excel or Google Sheets.',
        `<img src="${top}" style="height:130px;object-fit:cover;object-position:left top;border-bottom:1px solid #e2e8f0">${table}`);
});

test('4-languages', async () => {
    let found = null;
    for (const q of ['محمد حماقي', 'تامر حسني', 'عمرو دياب']) {
        await page.goto(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`);
        await page.locator('ytd-search a#video-title[href^="/watch?v="]').first().click();
        await page.waitForURL(/\/watch\?v=/);
        await openVideo(page.url());
        found = await page.evaluate(() => {
            for (const t of document.querySelectorAll('ytd-comment-thread-renderer')) {
                const text = t.querySelector('#content-text')?.textContent || '';
                const w = (text.match(/[ء-يً-ْ]{4,}/g) || [])
                    .find(x => /[ً-ْ]/.test(x) || /[أإآ]/.test(x));
                if (w) return w;
            }
            return null;
        });
        if (found) break;
    }
    expect(found, 'an Arabic comment with diacritics or hamza').toBeTruthy();
    const query = found.replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا');
    await search(query);
    const img = await cropComments();
    await compose('4-languages.png', 'Works in every language',
        // U+2068/U+2069 isolate the Arabic words so bidi can't reorder the quotes.
        'Accents and Arabic diacritics are ignored: "cafe" finds "café", "\u2068محمد\u2069" finds "\u2068مُحَمَّد\u2069".',
        `<img src="${img}">`);
});

test('5-dark-mode', async () => {
    await openVideo(ZOO_URL, DARK);
    await search('first');
    const img = await cropComments();
    await compose('5-dark-mode.png', 'Made for dark mode',
        "Follows YouTube's theme automatically, light or dark.",
        `<img src="${img}">`);
});
