# Testing checklist (v1.2.0)

## Setup
1. Go to `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick this folder. If the store version is installed, turn it off first.
2. To see logs, set `DEBUG = true` at the top of `content/content.js`, then click **Reload** on the extension card. Logs appear in the page's DevTools console with the prefix `[YT Comment Search]`.
3. After every code change, click **Reload** on the extension card, then reload the YouTube tab.

Automated checks:

```bash
npm install
npm run test:unit    # matcher and CSV export
npm run test:e2e     # loads the extension in Chromium on live YouTube (HEADED=1 to watch)
npx playwright test tests/checklist.spec.js   # automated version of this checklist
npm run lint         # web-ext lint (the Firefox-only gecko/data_collection messages can be ignored)
npm run build        # dist/youtube-comment-search-filter-<version>.zip
```

## Manual checklist

For each item, also confirm that the DevTools console shows no red errors from the extension.

### Normal video
- [ ] Open a video directly by URL and scroll to the comments. The search box appears once, under the "N Comments / Sort by" header.
- [ ] Type a word that appears in a few comments. Only those threads stay, the match is highlighted, and "Found N matching comments" is shown.
- [ ] Search for an author's handle (e.g. `@someone`). Their comments show up, including the channel owner's (badge-style name).
- [ ] Press Enter. The search runs immediately instead of after the 300 ms delay.
- [ ] Clear the box. Every comment comes back and no highlight is left.
- [ ] After a search and a reset, a comment with a **link, timestamp, @mention, hashtag or emoji** still looks the same and its links and timestamps are still clickable.
- [ ] Typing `k`, `j`, `f`, `m` or space in the box doesn't pause, seek, go fullscreen or mute the video.

### Export to CSV
- [ ] With a search active, **Export CSV** downloads `youtube-comments-<videoId>-<query>.csv`. The number of rows equals the "Found N" counter, and the button briefly shows "Exported N ✓".
- [ ] With no search, it exports every loaded comment and expanded reply.
- [ ] Opening the file in Excel or Google Sheets shows Arabic and emoji correctly, and the columns are: type, author, text, likes, published, replies, link.
- [ ] The links open the exact comment (`&lc=` in the URL).
- [ ] A comment starting with `=`, `+`, `-` or `@` shows as text, not a formula. Handles appear as `'@name`.
- [ ] A search with no matches, then Export, shows "No matching comments to export."

### Replies
- [ ] With a search active, a thread shows "(N hidden replies not searched)" for collapsed replies, and counts like `1.2K` are shown as 1200.
- [ ] Expand a thread's replies while a search is active. The new replies are filtered right away, so only matching replies are shown.
- [ ] A thread is shown when only one of its replies matches.

### Large comment count (10k+), e.g. a popular music video
- [ ] Search for something rare and keep scrolling. YouTube keeps loading comments, the page stays responsive, and the counter keeps going up.
- [ ] Type and delete quickly several times. Nothing freezes for more than a moment.

### Navigation without a page reload
- [ ] Start on the **YouTube home page** (not a video) and click a video. The search box appears when you scroll to the comments. *This was broken in 1.0.0.*
- [ ] Start from **search results** or a **channel page**, then click a video. Same result.
- [ ] Run a search, then click a video in the sidebar. On the new video the box is empty, no comments are hidden, and there's only one box.
- [ ] Use the browser Back and Forward buttons between two videos. Same result.
- [ ] Change **Sort by** (Top ↔ Newest) during a search. The box stays, and the new list is filtered with the same query.
- [ ] Open a video, minimize it to the miniplayer, then open another. There's no duplicate box and no errors.

### Comments disabled, live and premieres
- [ ] On a video with comments turned off, there's no error spam. If the box shows and you search, the message says "Comments are turned off for this video."
- [ ] On a live stream (chat, no comments), no box appears and nothing errors.

### Shorts and other pages (not supported)
- [ ] On `/shorts/...`, no search box appears and nothing errors.
- [ ] On the home, search and channel pages, nothing is injected.

### Languages and special characters
- [ ] Arabic: searching `محمد` finds `مُحَمَّد`, `احمد` finds `أحمد`, and `مدرسه` finds `مدرسة`.
- [ ] Accents: `cafe` finds `café`, and `uber` finds `über`.
- [ ] Emoji: searching `😂` or `❤` finds comments that show those emoji. The emoji themselves aren't highlighted (they're images), but the comment is kept.
- [ ] Mixed-script and right-to-left comments highlight the correct characters.
- [ ] Searching `(`, `[`, `*`, `\`, `$1` or `.*` doesn't error and only matches those literal characters.

### Theme
- [ ] YouTube **dark theme** (Settings → Appearance → Dark): the box, input, counter and messages are readable and the highlight is visible.
- [ ] YouTube **light theme**: same.
- [ ] With the OS in dark mode but YouTube in light mode (or the other way round), the highlight follows YouTube's theme.

### Popup
- [ ] On a video, the popup says "Active on this YouTube video!" and shows `Version 1.2.0 (dev)` for an unpacked copy (`Version 1.2.0` from the store).
- [ ] On another YouTube page, it says "Navigate to a video…". On a non-YouTube site, it says "Only works on YouTube videos".
- [ ] Rate, Source Code and Help open the right pages.
- [ ] `chrome://extensions` → Details → **Permissions** no longer lists "Read your browsing history".
