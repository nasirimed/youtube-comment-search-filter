// Automated version of TESTING.md, run against live YouTube with the unpacked
// extension loaded. Run: npx playwright test tests/checklist.spec.js
// Screenshots and a results summary go to test-results/checklist/.
//
// YouTube content changes (which videos exist, which comments load), so some
// checks look for a suitable comment first and are skipped, with a note, if
// none turns up. A skip means "check by hand", not a failure.
const { test, expect, chromium } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const EXT = path.resolve(__dirname, '..');
const OUT = path.resolve(__dirname, '..', 'test-results', 'checklist');
const ZOO = 'jNQXAC9IVRw'; // "Me at the zoo": 10M+ comments, emoji, channel-owner replies
const ZOO_URL = `https://www.youtube.com/watch?v=${ZOO}`;

test.describe.configure({ mode: 'default', timeout: 240000 });

let context;
let page;
const extErrors = [];
const results = [];

function note(msg) {
    results.push(`${test.info().title}: ${msg}`);
    console.log(`  · ${msg}`);
}

// Chrome derives an unpacked extension's ID from its absolute path.
function extensionId(dir) {
    const hash = crypto.createHash('sha256').update(dir).digest('hex').slice(0, 32);
    return [...hash].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

test.beforeAll(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    context = await chromium.launchPersistentContext('', {
        channel: 'chromium',
        headless: !process.env.HEADED,
        locale: 'en-US',
        colorScheme: 'light',
        viewport: { width: 1280, height: 900 },
        args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    });
    page = context.pages()[0] || await context.newPage();
    page.on('console', msg => {
        if (msg.type() === 'error' && msg.location().url.startsWith('chrome-extension://')) {
            extErrors.push(msg.text());
        }
    });
});

test.afterAll(async () => {
    fs.writeFileSync(path.join(OUT, 'results.txt'), results.join('\n') + '\n');
    await context?.close();
});

test.afterEach(async () => {
    const errors = extErrors.splice(0);
    expect(errors, 'console errors from the extension').toEqual([]);
    const problem = await page.evaluate(() => [...document.querySelectorAll('.yt-comment-error')]
        .some(e => e.offsetParent && /hit a problem/.test(e.textContent))).catch(() => false);
    expect(problem, 'generic error message shown').toBe(false);
});

// ---------- helpers ----------

const box = () => page.locator('.yt-comment-search-container');
const input = () => page.locator('.yt-comment-search-input');
const counter = () => page.locator('.yt-comment-results-counter');
const hiddenThreads = () => page.locator('ytd-comment-thread-renderer[style*="display: none"]');

async function dismissConsent() {
    if (/consent\./.test(page.url())) {
        await page.getByRole('button', { name: /reject all/i }).first().click();
        await page.waitForURL(/www\.youtube\.com/);
    }
}

async function load(url) {
    await page.goto(url);
    await dismissConsent();
}

async function scrollUntilBox(maxSteps = 30) {
    for (let i = 0; i < maxSteps && !(await box().first().isVisible()); i++) {
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(700);
    }
    await expect(box()).toHaveCount(1);
}

async function loadThreads(min, maxSteps = 40) {
    for (let i = 0; i < maxSteps; i++) {
        if (await page.locator('ytd-comment-thread-renderer').count() >= min) return;
        await page.mouse.wheel(0, 900);
        await page.waitForTimeout(600);
    }
}

async function search(q, { enter = true } = {}) {
    await input().fill(q);
    if (enter) await input().press('Enter');
    await page.waitForTimeout(400);
}

async function clickResult(query, opts = {}) {
    const sp = opts.live ? '&sp=EgJAAQ%253D%253D' : '';
    await load(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}${sp}`);
    const link = page.locator('ytd-search a#video-title[href^="/watch?v="], ytd-search a#thumbnail[href^="/watch?v="]')
        .filter({ visible: true }).first();
    await link.waitFor({ timeout: 20000 });
    const href = await link.getAttribute('href');
    await link.click(); // single-page navigation
    await page.waitForURL(/\/watch\?v=/);
    return href;
}

// Finds a loaded thread whose comment text fits `kind`, returning
// { index, value, html } or null.
async function findThread(kind) {
    return page.evaluate(kind => {
        const pickers = {
            richWord(text, el) {
                if (!el.querySelector('a, img')) return null;
                const w = text.split(/\s+/).filter(x => /^[a-z]{4,}$/i.test(x));
                return w.length ? w.sort((a, b) => b.length - a.length)[0] : null;
            },
            arabic(text) {
                const words = text.match(/[\u0621-\u064A\u064B-\u0652\u0640]{3,}/g) || [];
                return words.find(w => /[\u0623\u0625\u0622\u0629\u0649\u064B-\u0652\u0640]/.test(w)) || null;
            },
            accented(text) {
                return (text.match(/[A-Za-z]*[À-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ]{2,}/) || [null])[0];
            },
            emoji(text, el) {
                return el.querySelector('img[alt]')?.alt || null;
            },
        };
        const threads = [...document.querySelectorAll('ytd-comment-thread-renderer')];
        for (let i = 0; i < threads.length; i++) {
            const el = threads[i].querySelector('#content-text');
            if (!el) continue;
            const value = pickers[kind](el.textContent, el);
            if (value) return { index: i, value, html: el.innerHTML };
        }
        return null;
    }, kind);
}

async function threadVisible(index) {
    return page.evaluate(i => {
        const t = document.querySelectorAll('ytd-comment-thread-renderer')[i];
        return !!t && t.style.display !== 'none';
    }, index);
}

// Tests can run after a browser restart (Playwright restarts it after a
// failure), so checks that need the zoo video open it if it isn't already.
async function ensureZoo(minThreads = 20) {
    const ready = page.url().includes(ZOO) && await box().first().isVisible().catch(() => false);
    if (!ready) {
        await load(ZOO_URL);
        await scrollUntilBox();
    }
    await loadThreads(minThreads);
    if (await input().inputValue()) await search('');
}

// What a comment looks like to a person: text, link targets, emoji.
async function commentFingerprint(locator) {
    return locator.evaluate(el => ({
        text: el.textContent,
        links: [...el.querySelectorAll('a')].map(a => a.getAttribute('href')),
        emoji: [...el.querySelectorAll('img')].map(i => i.alt),
        elements: el.querySelectorAll('*').length,
    }));
}

async function shot(name, locator) {
    const file = path.join(OUT, `${name}.png`);
    if (locator) await locator.screenshot({ path: file });
    else await page.screenshot({ path: file });
}

// ---------- Normal video ----------

test('normal: direct load shows exactly one box under the header', async () => {
    await load(ZOO_URL);
    await scrollUntilBox();
    await loadThreads(20);
    const afterHeader = await page.evaluate(() => {
        const header = document.querySelector('ytd-comments-header-renderer');
        return header?.nextElementSibling?.classList.contains('yt-comment-search-container');
    });
    expect(afterHeader).toBe(true);
    await expect(box()).toHaveCount(1);
});

test('normal: text search, author search, Enter, reset', async () => {
    await ensureZoo();
    await search('ZOO', { enter: false });
    await page.waitForTimeout(500);
    await expect(counter()).toHaveText(/Found \d+ matching comment/);
    note(`"ZOO" (debounced) → ${await counter().innerText()}`);

    const author = await page.evaluate(() => {
        const t = [...document.querySelectorAll('ytd-comment-thread-renderer')]
            .map((th, i) => ({ i, a: th.querySelector('#author-text:not([hidden])')?.textContent.trim() }))
            .find(x => x.a && x.a.length > 6);
        return t;
    });
    expect(author).toBeTruthy();
    const part = author.a.slice(1, 7).toUpperCase();
    await search(part);
    expect(await threadVisible(author.i)).toBe(true);
    note(`author "${author.a}" found by "${part}" → ${await counter().innerText()}`);

    // Channel owner (badge-style name, #author-text hidden)
    const owner = await page.evaluate(() => [...document.querySelectorAll('ytd-comment-thread-renderer')]
        .findIndex(th => th.querySelector('#author-text[hidden]')));
    if (owner >= 0) {
        await search('sandiegozoo');
        expect(await threadVisible(owner)).toBe(true);
        note('channel-owner badge author found by name');
    }

    await input().fill('');
    await input().fill('jawed');
    await input().press('Enter');
    await expect(counter()).toBeVisible({ timeout: 250 }); // well under the 300 ms debounce
    note('Enter searches immediately');

    await search('');
    await expect(hiddenThreads()).toHaveCount(0);
    await expect(counter()).toBeHidden();
});

test('normal: links, timestamps and emoji unchanged after search and reset', async () => {
    await ensureZoo(60);
    const found = await findThread('richWord');
    test.skip(!found, 'no loaded comment with a link, timestamp or emoji');
    const t = page.locator('ytd-comment-thread-renderer').nth(found.index);
    const text = t.locator('#content-text');
    // YouTube lazy-loads emoji images (adds src/class), so compare what a person sees.
    const before = await commentFingerprint(text);
    await search(found.value);
    expect(await threadVisible(found.index)).toBe(true);
    await t.scrollIntoViewIfNeeded();
    await shot('rich-comment-highlighted', t);
    const during = await commentFingerprint(text);
    await search('');
    const after = await commentFingerprint(text);
    expect(during).toEqual(before);
    expect(after).toEqual(before);
    note(`comment with link/emoji searched by "${found.value}"; text, links and emoji unchanged (${before.links.length} links, ${before.emoji.length} emoji)`);
});

test('normal: typing in the box does not trigger YouTube shortcuts', async () => {
    await ensureZoo();
    await page.evaluate(() => { const v = document.querySelector('video'); v.pause(); v.currentTime = 5; });
    const before = await page.evaluate(() => {
        const v = document.querySelector('video');
        return { paused: v.paused, muted: v.muted, t: Math.round(v.currentTime) };
    });
    await input().click();
    await input().pressSequentially('kjfm l', { delay: 60 });
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => {
        const v = document.querySelector('video');
        return { paused: v.paused, muted: v.muted, t: Math.round(v.currentTime), fs: !!document.fullscreenElement };
    });
    expect(after).toEqual({ ...before, fs: false });
    await expect(input()).toHaveValue('kjfm l');
    await search('');
});

// ---------- CSV export ----------

// Minimal RFC 4180 parser for checking exported files.
function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (c === '"') quoted = false;
            else cell += c;
        } else if (c === '"') quoted = true;
        else if (c === ',') { row.push(cell); cell = ''; }
        else if (c === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
        else cell += c;
    }
    return rows;
}

async function exportCsv() {
    const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 15000 }),
        page.locator('.yt-comment-export-button').click(),
    ]);
    const file = path.join(OUT, download.suggestedFilename());
    await download.saveAs(file);
    const raw = fs.readFileSync(file, 'utf8');
    return { name: download.suggestedFilename(), raw, rows: parseCsv(raw.replace(/^\uFEFF/, '')) };
}

test('export: matching comments to CSV', async () => {
    await load(ZOO_URL);
    await scrollUntilBox();
    await loadThreads(40);
    await search('zoo');
    const found = Number((await counter().innerText()).match(/Found (\d+)/)[1]);
    const csv = await exportCsv();
    expect(csv.name).toBe(`youtube-comments-${ZOO}-zoo.csv`);
    expect(csv.raw.startsWith('\uFEFF')).toBe(true);
    const [header, ...rows] = csv.rows;
    expect(header).toEqual(['type', 'author', 'text', 'likes', 'published', 'replies', 'link']);
    expect(rows.length, 'CSV rows = "Found N"').toBe(found);
    for (const r of rows) {
        const [type, author, text, , published, , link] = r;
        expect(['comment', 'reply']).toContain(type);
        expect(/zoo/i.test(text) || /zoo/i.test(author), `row matches: ${author} ${text.slice(0, 40)}`).toBe(true);
        expect(published).not.toBe('');
        expect(link).toMatch(new RegExp(`^https://www\\.youtube\\.com/watch\\?v=${ZOO}&lc=`));
    }
    await expect(page.locator('.yt-comment-export-button')).toHaveText(/Exported \d+/);
    note(`${csv.name}: ${rows.length} rows = counter; first: ${JSON.stringify(rows[0]).slice(0, 160)}`);
});

test('export: everything loaded when not searching; empty-state message', async () => {
    await search('');
    const expected = await page.evaluate(() => {
        const top = [...document.querySelectorAll('ytd-comment-thread-renderer')]
            .filter(t => !t.parentElement.closest('ytd-comment-thread-renderer'));
        let n = 0;
        for (const t of top) {
            const main = t.querySelector('ytd-comment-view-model');
            if (main) n++;
            n += [...(t.querySelector('#replies')?.querySelectorAll('ytd-comment-view-model') || [])]
                .filter(r => r !== main).length;
        }
        return n;
    });
    const csv = await exportCsv();
    expect(csv.rows.length - 1).toBe(expected);
    note(`no search: ${csv.rows.length - 1} rows (all loaded comments and replies)`);

    await search('zzqqxx-no-such-comment');
    await page.locator('.yt-comment-export-button').click();
    await expect(page.locator('.yt-comment-error')).toHaveText('No matching comments to export.');
    await search('');
});

// ---------- Replies ----------

test('replies: collapsed counts, expanding during a search filters new replies', async () => {
    await ensureZoo();
    await search('zoo');
    const text = await counter().innerText();
    expect(text).not.toMatch(/NaN/);
    note(`counter: ${text}`);

    // Find the visible "N replies" button by its label; YouTube's wrapper ids vary.
    const idx = await page.evaluate(() => [...document.querySelectorAll('ytd-comment-thread-renderer')]
        .findIndex(t => t.style.display !== 'none' &&
            [...t.querySelectorAll('#replies button')].some(b =>
                /^\d[\d.,]*\s*[KkMm]?\s+repl/i.test(b.innerText.trim()) && b.getBoundingClientRect().height > 0)));
    test.skip(idx < 0, 'no visible thread with collapsed replies');
    const thread = page.locator('ytd-comment-thread-renderer').nth(idx);
    // There can be a hidden duplicate of the button; click the visible one.
    await thread.evaluate(t => {
        const b = [...t.querySelectorAll('#replies button')].find(b =>
            /^\d[\d.,]*\s*[KkMm]?\s+repl/i.test(b.innerText.trim()) && b.getBoundingClientRect().height > 0);
        b.scrollIntoView({ block: 'center' });
        b.click();
    });
    await expect.poll(() => thread.locator('#replies ytd-comment-view-model').count(), { timeout: 20000 })
        .toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    const check = await thread.evaluate(t => [...t.querySelectorAll('#replies ytd-comment-view-model')].map(r => ({
        hidden: r.style.display === 'none',
        matches: /zoo/i.test(r.querySelector('#content-text')?.textContent || '') ||
            /zoo/i.test(r.querySelector('#author-text')?.textContent || ''),
    })));
    const wrong = check.filter(r => r.hidden === r.matches);
    expect(wrong).toEqual([]);
    note(`expanded ${check.length} replies: ${check.filter(r => !r.hidden).length} shown, ${check.filter(r => r.hidden).length} hidden, all consistent`);
    await search('');
});

// ---------- Large comment count ----------

test('large: rare search while YouTube keeps loading stays responsive', async () => {
    await ensureZoo();
    await page.evaluate(() => {
        window.__longTasks = [];
        new PerformanceObserver(l => l.getEntries().forEach(e => window.__longTasks.push(e.duration)))
            .observe({ type: 'longtask', buffered: false });
    });
    const start = await page.locator('ytd-comment-thread-renderer').count();
    await search('zzqqxx-no-such-comment');
    const t0 = Date.now();
    while (Date.now() - t0 < 45000) {
        await page.mouse.wheel(0, 3000);
        await page.waitForTimeout(400);
    }
    // Top-level threads only; replies are nested thread elements hidden individually.
    const [end, hidden] = await page.evaluate(() => {
        const top = [...document.querySelectorAll('ytd-comment-thread-renderer')]
            .filter(t => !t.parentElement.closest('ytd-comment-thread-renderer'));
        return [top.length, top.filter(t => t.style.display === 'none').length];
    });
    const tasks = await page.evaluate(() => window.__longTasks);
    const max = Math.round(Math.max(0, ...tasks));
    note(`threads ${start} → ${end} in 45 s with no-match search; ${hidden} hidden; long tasks: ${tasks.length}, max ${max} ms`);
    expect(hidden).toBe(end);
    expect(max).toBeLessThan(1000);

    await page.evaluate(() => { window.__longTasks = []; });
    for (let i = 0; i < 8; i++) {
        await input().pressSequentially('the zoo', { delay: 30 });
        for (let k = 0; k < 7; k++) await input().press('Backspace');
    }
    await search('the');
    const tasks2 = await page.evaluate(() => window.__longTasks);
    note(`rapid typing over ${end} threads: long tasks ${tasks2.length}, max ${Math.round(Math.max(0, ...tasks2))} ms; ${await counter().innerText()}`);
    expect(Math.max(0, ...tasks2)).toBeLessThan(1000);
    await search('');
});

// ---------- Navigation ----------

test('navigation: home page → video', async () => {
    await load('https://www.youtube.com/');
    const link = page.locator('ytd-rich-item-renderer a[href^="/watch?v="]').filter({ visible: true }).first();
    const has = await link.waitFor({ timeout: 10000 }).then(() => true, () => false);
    test.skip(!has, 'home feed is empty for a signed-out fresh profile (channel and search cases cover this path)');
    await link.click();
    await page.waitForURL(/\/watch\?v=/);
    await scrollUntilBox();
});

test('navigation: channel page → video', async () => {
    await load('https://www.youtube.com/@jawed/videos');
    const link = page.locator(`a[href*="watch?v=${ZOO}"]`).filter({ visible: true }).first();
    await link.click();
    await page.waitForURL(new RegExp(ZOO));
    await scrollUntilBox();
    await loadThreads(10);
});

test('navigation: search results → video', async () => {
    await clickResult('me at the zoo jawed');
    await scrollUntilBox();
});

test('navigation: video → video, then Back and Forward', async () => {
    await load(ZOO_URL);
    await scrollUntilBox();
    await loadThreads(10);
    await search('zoo');
    await expect(counter()).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('ytd-watch-next-secondary-results-renderer a[href^="/watch?v="]')
        .filter({ visible: true }).first().click();
    await page.waitForURL(u => !u.href.includes(ZOO));
    await expect(hiddenThreads()).toHaveCount(0);
    await scrollUntilBox();
    await expect(input()).toHaveValue('');
    note(`next video ${new URL(page.url()).searchParams.get('v')}: one box, empty, nothing hidden`);

    await page.goBack();
    await page.waitForURL(new RegExp(ZOO));
    await expect(hiddenThreads()).toHaveCount(0);
    await scrollUntilBox();
    await expect(input()).toHaveValue('');

    await page.goForward();
    await page.waitForURL(u => !u.href.includes(ZOO));
    await scrollUntilBox();
    await expect(input()).toHaveValue('');
    await expect(hiddenThreads()).toHaveCount(0);
});

test('navigation: changing Sort by during a search keeps the box and re-filters', async () => {
    await load(ZOO_URL);
    await scrollUntilBox();
    await loadThreads(10);
    await search('the');
    await page.locator('ytd-comments-header-renderer #sort-menu').first().click();
    const newest = page.locator('tp-yt-paper-item').filter({ hasText: /^\s*Newest/ }).filter({ visible: true }).first();
    await newest.click();
    await page.waitForTimeout(4000);
    await expect(box()).toHaveCount(1);
    await expect(input()).toHaveValue('the');
    const wrong = await page.evaluate(() => [...document.querySelectorAll('ytd-comment-thread-renderer')]
        .filter(t => t.style.display !== 'none')
        .filter(t => !/the/i.test(t.textContent)).length);
    expect(wrong).toBe(0);
    note(`after switching to Newest: ${await page.locator('ytd-comment-thread-renderer').count()} threads, ${await hiddenThreads().count()} hidden; ${await counter().innerText().catch(() => '')}`);
    await search('');
});

// ---------- Comments disabled, live ----------

test('comments turned off: no box or a clear message, no errors', async () => {
    await clickResult('cocomelon wheels on the bus');
    for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 600); await page.waitForTimeout(600); }
    const state = await page.evaluate(() => ({
        message: document.querySelector('ytd-comments ytd-message-renderer')?.innerText.trim().slice(0, 80) || null,
        threads: document.querySelectorAll('ytd-comment-thread-renderer').length,
        boxes: document.querySelectorAll('.yt-comment-search-container').length,
    }));
    note(`${page.url()}: ${JSON.stringify(state)}`);
    test.skip(state.threads > 0, 'this result has comments enabled; check a comments-off video by hand');
    if (state.boxes) {
        await search('hello');
        await expect(page.locator('.yt-comment-error')).toHaveText(/turned off|No comments found/);
        note(`message: ${await page.locator('.yt-comment-error').innerText()}`);
    }
    await shot('comments-off');
});

test('live stream: nothing breaks', async () => {
    await clickResult('news', { live: true });
    for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 600); await page.waitForTimeout(800); }
    note(`${page.url()}: boxes=${await box().count()}, threads=${await page.locator('ytd-comment-thread-renderer').count()}`);
});

// ---------- Shorts and other pages ----------

test('shorts: no box, no errors', async () => {
    await load('https://www.youtube.com/shorts');
    await page.waitForURL(/\/shorts\/.+/, { timeout: 20000 });
    const comments = page.locator('ytd-reel-video-renderer[is-active] #comments-button button, #comments-button button')
        .filter({ visible: true }).first();
    if (await comments.isVisible().catch(() => false)) {
        await comments.click();
        await page.waitForTimeout(4000);
    }
    await expect(box()).toHaveCount(0);
    note(`${page.url()}: no search box (Shorts comments panel ${await page.locator('ytd-engagement-panel-section-list-renderer ytd-comment-thread-renderer').count() ? 'open with comments' : 'not loaded'})`);
});

test('other pages: nothing injected on home, search or channel', async () => {
    for (const url of ['https://www.youtube.com/', 'https://www.youtube.com/results?search_query=zoo', 'https://www.youtube.com/@jawed']) {
        await load(url);
        await page.waitForTimeout(2500);
        await expect(box()).toHaveCount(0);
    }
});

// ---------- Languages and special characters ----------

test('arabic: search without tashkeel and with plain alef matches', async () => {
    let found = null;
    for (const q of ['محمد حماقي', 'تامر حسني', 'عمرو دياب']) {
        await clickResult(q);
        await scrollUntilBox();
        await loadThreads(60);
        found = await findThread('arabic');
        if (found) break;
    }
    test.skip(!found, 'no Arabic comment with hamza/ta marbuta/tashkeel loaded');
    const query = found.value
        .replace(/[ً-ْـ]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي');
    await search(query);
    expect(await threadVisible(found.index)).toBe(true);
    note(`comment word "${found.value}" found by "${query}" → ${await counter().innerText()}`);
    const t = page.locator('ytd-comment-thread-renderer').nth(found.index);
    await t.scrollIntoViewIfNeeded();
    await shot('arabic-highlight', t);
    await search('');
});

test('accents: search without accents matches accented words', async () => {
    let found = null;
    for (const q of ['canción española', 'chanson française']) {
        await clickResult(q);
        await scrollUntilBox();
        await loadThreads(60);
        found = await findThread('accented');
        if (found) break;
    }
    test.skip(!found, 'no accented comment loaded');
    const query = found.value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    await search(query);
    expect(await threadVisible(found.index)).toBe(true);
    note(`"${found.value}" found by "${query}"`);
    const t = page.locator('ytd-comment-thread-renderer').nth(found.index);
    await t.scrollIntoViewIfNeeded();
    await shot('accent-highlight', t);
    await search('');
});

test('emoji: searching an emoji finds comments showing it', async () => {
    await load(ZOO_URL);
    await scrollUntilBox();
    await loadThreads(60);
    const found = await findThread('emoji');
    test.skip(!found, 'no emoji comment loaded');
    await search(found.value);
    expect(await threadVisible(found.index)).toBe(true);
    note(`emoji ${found.value} → ${await counter().innerText()}`);
    await search('');
});

test('special characters do not error and match literally', async () => {
    for (const q of ['(', '[', '*', '\\', '$1', '.*']) {
        await search(q);
        const shown = await page.evaluate(q => [...document.querySelectorAll('ytd-comment-thread-renderer')]
            .filter(t => t.style.display !== 'none')
            .every(t => t.textContent.includes(q)), q);
        expect(shown, `visible threads all contain "${q}"`).toBe(true);
    }
    await search('');
});

// ---------- Theme ----------

async function setTheme(pref) {
    await context.addCookies([{ name: 'PREF', value: pref, domain: '.youtube.com', path: '/' }]);
}

for (const [name, pref, scheme] of [
    ['dark', 'f6=400&hl=en', 'light'],
    ['light', 'f6=80000&hl=en', 'light'],
    ['light-youtube-dark-os', 'f6=80000&hl=en', 'dark'],
]) {
    test(`theme: ${name}`, async () => {
        await setTheme(pref);
        await page.emulateMedia({ colorScheme: scheme });
        await load(ZOO_URL);
        await scrollUntilBox();
        await loadThreads(10);
        await search('zoo');
        const dark = await page.evaluate(() => document.documentElement.hasAttribute('dark'));
        const colors = await page.evaluate(() => {
            const s = e => getComputedStyle(document.querySelector(e));
            return {
                container: s('.yt-comment-search-container').backgroundColor,
                input: s('.yt-comment-search-input').color,
                inputBg: s('.yt-comment-search-input').backgroundColor,
                counter: s('.yt-comment-results-counter').color,
                button: s('.yt-comment-export-button').color,
            };
        });
        note(`html[dark]=${dark}; ${JSON.stringify(colors)}`);
        if (name === 'dark') expect(dark).toBe(true);
        else expect(dark).toBe(false);
        // Text must contrast with the theme: light text on dark, dark text on light.
        const lum = c => { const [r, g, b] = c.match(/\d+/g).map(Number); return (r + g + b) / 3; };
        for (const key of ['input', 'counter', 'button']) {
            if (dark) expect(lum(colors[key]), `${key} text on dark`).toBeGreaterThan(150);
            else expect(lum(colors[key]), `${key} text on light`).toBeLessThan(110);
        }
        await page.locator('ytd-comments-header-renderer').scrollIntoViewIfNeeded();
        await page.mouse.wheel(0, 150);
        await page.waitForTimeout(500);
        await shot(`theme-${name}`);
        await search('');
    });
}

// ---------- Popup ----------

test('popup: version, status and permissions', async () => {
    const id = extensionId(EXT);
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup/popup.html`);
    await expect(popup.locator('#version')).toHaveText('Version 1.2.0 (dev)');
    for (const b of ['#rateBtn', '#githubBtn', '#helpBtn']) await expect(popup.locator(b)).toBeVisible();
    note(`status on its own tab: "${await popup.locator('#status').innerText()}"`);
    await popup.screenshot({ path: path.join(OUT, 'popup.png') });

    await popup.goto(`chrome://extensions/?id=${id}`);
    await popup.waitForTimeout(1500);
    const details = await popup.locator('extensions-detail-view').innerText().catch(() => '');
    const perms = (details.match(/Permissions\n([\s\S]*?)\n(Site access|Allow|Inspect|Source)/) || [])[1] || details.slice(0, 400);
    note(`chrome://extensions permissions: ${perms.replace(/\n/g, ' | ')}`);
    expect(details).not.toMatch(/browsing history/i);
    await popup.close();
});
