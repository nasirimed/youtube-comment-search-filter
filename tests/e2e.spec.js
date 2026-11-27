// Loads the unpacked extension in Chromium and checks it on live YouTube.
// Run: npm run test:e2e   (HEADED=1 npm run test:e2e to watch)
// Needs network access. YouTube consent pages and bot checks can make this
// flaky, so treat a failure as "look manually", not proof of a bug.
const { test, expect, chromium } = require('@playwright/test');
const path = require('path');

const EXTENSION_PATH = path.resolve(__dirname, '..');
const VIDEO_QUERY = 'me at the zoo jawed';
const VIDEO_ID = 'jNQXAC9IVRw';

let context;
let page;

test.beforeAll(async () => {
    context = await chromium.launchPersistentContext('', {
        channel: 'chromium',
        headless: !process.env.HEADED,
        locale: 'en-US',
        viewport: { width: 1280, height: 900 },
        args: [
            `--disable-extensions-except=${EXTENSION_PATH}`,
            `--load-extension=${EXTENSION_PATH}`,
        ],
    });
    page = context.pages()[0] || await context.newPage();
    page.on('pageerror', err => console.log('[page error]', err.message));
});

test.afterAll(async () => {
    await context?.close();
});

async function dismissConsent() {
    if (/consent\./.test(page.url())) {
        await page.getByRole('button', { name: /reject all/i }).first().click();
        await page.waitForURL(/youtube\.com\/(?!.*consent)/);
    }
}

// Comments only load once the user scrolls down to them.
async function scrollUntilSearchBox() {
    const box = page.locator('.yt-comment-search-container');
    for (let i = 0; i < 30 && !(await box.isVisible()); i++) {
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(700);
    }
    await expect(box).toHaveCount(1);
    await expect(box).toBeVisible();
    return box;
}

async function threadsLoaded() {
    await expect.poll(() => page.locator('ytd-comment-thread-renderer').count(), { timeout: 30000 })
        .toBeGreaterThan(5);
}

test('initializes after in-app navigation from search results', async () => {
    await page.goto(`https://www.youtube.com/results?search_query=${encodeURIComponent(VIDEO_QUERY)}`);
    await dismissConsent();
    // Clicking a result is a single-page navigation: no new page load.
    await page.locator(`ytd-search a[href*="watch?v=${VIDEO_ID}"]`).filter({ visible: true }).first().click();
    await page.waitForURL(new RegExp(`watch\\?v=${VIDEO_ID}`));
    await scrollUntilSearchBox();
    await threadsLoaded();
});

test('filters, highlights without changing comment HTML, and resets', async () => {
    const input = page.locator('.yt-comment-search-input');
    const firstText = page.locator('ytd-comment-thread-renderer #content-text').first();
    const htmlBefore = await firstText.innerHTML();

    await input.fill('zoo');
    const counter = page.locator('.yt-comment-results-counter');
    await expect(counter).toBeVisible();
    await expect(counter).toHaveText(/Found \d+ matching comment/);

    const hidden = await page.locator('ytd-comment-thread-renderer[style*="display: none"]').count();
    expect(hidden).toBeGreaterThan(0);
    // Highlights come from the CSS Custom Highlight API, not injected markup.
    await expect(page.locator('#content-text .yt-comment-highlight')).toHaveCount(0);

    await input.fill('');
    await expect(counter).toBeHidden();
    await expect(page.locator('ytd-comment-thread-renderer[style*="display: none"]')).toHaveCount(0);
    expect(await firstText.innerHTML()).toBe(htmlBefore);
});

test('special characters and no-match queries do not break search', async () => {
    const input = page.locator('.yt-comment-search-input');
    for (const q of ['(', '[*', '\\', 'zzqqxx-no-such-comment']) {
        await input.fill(q);
        await input.press('Enter');
        await expect(page.locator('.yt-comment-error')).toBeHidden();
    }
    await expect(page.locator('.yt-comment-no-results')).toBeVisible();
    await input.fill('');
});

test('re-initializes when moving to another video without a reload', async () => {
    const input = page.locator('.yt-comment-search-input');
    await input.fill('zoo');
    await expect(page.locator('.yt-comment-results-counter')).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, 0));
    const next = page.locator('ytd-watch-next-secondary-results-renderer a[href^="/watch?v="]').first();
    await next.click();
    await page.waitForURL(url => !url.href.includes(VIDEO_ID));

    // The old box and the old query are gone; nothing is left hidden.
    await expect(page.locator('ytd-comment-thread-renderer[style*="display: none"]')).toHaveCount(0);
    const box = await scrollUntilSearchBox();
    await expect(box.locator('.yt-comment-search-input')).toHaveValue('');
});
