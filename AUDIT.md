# Audit: YouTube Comment Search & Filter (v1.0.0)

Audited 2026-11-27 against the live YouTube DOM. Priorities: **Critical** = broken for users today, **High** = serious bug or risk, **Medium** = wrong in some cases, **Low** = cleanup.

Decisions taken with the owner: remove the `tabs` permission and the redundant `host_permissions`; fix SPA navigation for `/watch` only (Shorts and m.youtube.com stay out of scope); highlight with the CSS Custom Highlight API; normalize matching (accents, Arabic, emoji).


### Architecture
- `manifest.json`: MV3, valid JSON. Has an action popup and one content script (`content/content.js` + `content.css`) matched only to `*://www.youtube.com/watch*`. There is **no service worker**, so there are no MV3 worker-lifecycle issues.
- `content/content.js`: the `YouTubeCommentSearch` class waits for `ytd-comments#comments`, injects the UI after `ytd-comments-header-renderer`, and filters the **DOM** (comment-scraping only, with no youtubei or Data API calls). A MutationObserver re-filters when threads are added. Lines 350–405 hold a second, leftover UI implementation.
- `popup/*`: static info page with Rate, GitHub and Help buttons and a status line based on the active tab's URL. It doesn't talk to the content script.
- Data flow: YouTube renders comments into the DOM → the content script reads `#content-text` and `#author-text` → it toggles `display` and rewrites `innerHTML` to highlight.

### Live DOM check (current YouTube, checked in browser)
- These still match: `ytd-comments#comments`, `ytd-item-section-renderer #contents`, `ytd-comment-thread-renderer`, `ytd-comment-view-model`, `yt-attributed-string#content-text`, `#author-text`, `#replies`, and `#more-replies` ("985 replies"). `ytd-comment-renderer` no longer appears.
- Emoji are rendered as `<img alt="😳">`, so `textContent` never sees them.
- For channel and verified authors, `#author-text` is `hidden` and the name shows in `ytd-author-comment-badge-renderer`. The text is still readable.
- YouTube enforces **Trusted Types**: `innerHTML = string` throws in the page's main world.
- On SPA navigation, `yt-navigate-finish` fires and the **same `#contents` element is reused**, so leftover state (query, inline styles) carries over to the next video.

### Critical (broken for users)
1. **`content.js:158, 350–405` — dead duplicate UI throws errors.** The observer calls `insertSearchForm()` on every mutation. Whenever our container is missing (after navigation, a sort change or a header re-render), it inserts a second form whose handlers call `searchComments()`, **which is never defined**. Typing then throws `ReferenceError` and search silently does nothing. *Fix:* delete lines 350–405 and have a single owner re-inject the real UI when it's missing.
2. **`manifest.json:24` + no navigation handling — the extension never loads after in-app navigation.** Content scripts only inject on a full page load. If a user opens youtube.com (home, search or a channel) and clicks a video, the script never runs. On video → video navigation, the old query, hidden threads and observer carry over, so the new video's comments can be hidden by the previous search. *Fix:* match `https://www.youtube.com/*` (already covered by the existing access, so no new warning). Activate only when `location.pathname === '/watch'`. Listen for `yt-navigate-finish` and `yt-page-data-updated` to tear down state (disconnect observers, clear the query and inline styles, clear highlights) and re-initialize.
3. **`content.js:305–315` — XSS and content loss in highlighting.** `commentText.innerHTML = text.replace(regex, '<span…>$1</span>')` re-parses comment *text* as HTML, so a comment containing `<img src=x onerror=…>` would run when matched. It also strips links, timestamps, @mentions, hashtags and emoji images. Reset (`textContent = textContent`, `:326`) never brings them back. It may also throw under Trusted Types. *Fix:* use the CSS Custom Highlight API (`CSS.highlights` plus `::highlight(yt-comment-search)`), building `Range`s over text nodes so YouTube's DOM is never mutated. Reset becomes `CSS.highlights.delete(...)`.
4. **`content.js:313` — unescaped regex.** A query containing `(`, `[`, `*`, `+`, `?` or `\` throws `SyntaxError` inside an async function. It's an unhandled rejection, so the search freezes. *Fix:* the Highlight API rewrite uses index-based matching with no RegExp.

### High
5. **`content.js:298` — fragile author lookup.** `authorElement.querySelector('span.style-scope.ytd-comment-view-model').textContent` throws if the span changes, which aborts the whole filter loop. *Fix:* use `#author-text` textContent with a fallback to `ytd-author-comment-badge-renderer #name`, read through a central selector list with optional chaining.
6. **`content.js:146–176, 209–214` — slow on large threads.** Each batch hides *every* thread, then re-matches all of them and rewrites their innerHTML. Hiding everything exposes YouTube's continuation spinner, which loads more comments, which triggers another full re-filter: O(n²) work that freezes on 10k+ comment videos. *Fix:* filter incrementally (only newly added threads), cache normalized text per element in a `WeakMap`, batch with `requestAnimationFrame`, and only toggle display when it changes.
7. **`content.js:166–169` — expanded replies are never filtered.** The observer uses `subtree:false`, so replies loaded by "N replies" aren't filtered or counted. *Fix:* observe with `subtree:true`, but only react to added `ytd-comment-view-model` and `ytd-comment-thread-renderer` nodes.
8. **`content.js:26–44, 162–173` — endless polling and lost observers.** `waitForComments` and `startObserving` poll every 1 s forever, including on pages with no comments, and observers are never disconnected. *Fix:* use one bounded wait (MutationObserver on `ytd-app` with a timeout) that can be cancelled on navigation. Track observers and timers in the instance and clean them up in `teardown()`.
9. **Errors are swallowed silently.** There's no try/catch, so failures leave a dead search box. *Fix:* wrap the entry points and show the existing `.yt-comment-error` box ("Comment search hit a problem — try reloading the page"). Add `const DEBUG = false` with a `log()` helper (console only, no collection).
10. **`manifest.json:30–36` — permissions (approved).** `tabs` triggers the "Read your browsing history" warning, and `host_permissions` repeats what the content script already has. The popup's `tabs.query` URL read works with `activeTab`. *Fix:* keep only `activeTab`.

### Medium
11. **Emoji can't be searched.** Emoji are `<img alt>`, so `textContent` misses them. *Fix:* build searchable text from a text-node and `img[alt]` walk.
12. **Normalization (approved).** Matching only uses `toLowerCase`. *Fix:* `normalize('NFKD')`, strip `\p{M}` (accents and Arabic tashkeel), remove tatweel `ـ`, fold أإآٱ→ا, ة→ه and ى→ي, then `toLocaleLowerCase`. Keep an index map so highlights land on the original characters.
13. **`content.js:212, 235–237` — hidden-reply count is wrong.** `includes('0')` drops "10 replies" and "1.0K replies". `parseInt("1.2K")` gives 1, and localized text (Arabic digits) gives NaN. *Fix:* parse with a regex that handles Arabic-Indic digits and K/M suffixes, falling back to "some" when unparseable.
14. **Comments turned off, live streams and premieres.** The UI injects and then says "Try scrolling down to load comments". *Fix:* detect `ytd-message-renderer` in the comments section and show "Comments are turned off for this video." If no comments section appears within the timeout, inject nothing.
15. **`content.js:204–207` — stale counter.** The early return leaves the previous results counter and no-results message visible. *Fix:* reset both before returning.
16. **`content.css:85–89` — dark mode follows the OS.** Highlight dark mode uses `prefers-color-scheme`, but YouTube's theme is `html[dark]`. *Fix:* use `html[dark] ::highlight(...)`. Check that `--yt-spec-brand-background-solid` and `--yt-spec-10-percent-layer` still resolve, and add fallbacks.

### Low
17. `popup.js:68` crashes if `tab.url` is undefined → add a guard. `popup.html:99` hardcodes "Version 1.0.0" → read it from `chrome.runtime.getManifest()`. `popup.js:80–89`: the `trackClick` console.log is dead code → remove it. `popup.js:3` uses the old `chrome.google.com/webstore` URL → switch to `chromewebstore.google.com`.
18. `content.js:10` `originalComments` is unused. The commented-out `console.log` lines will be replaced by `log()`. `content.css:44–48, 74–77` style elements that no longer exist.
19. `keypress` is deprecated → use `keydown`. Stop propagation of key events from our input so YouTube hotkeys never fire while typing.
20. Unsupported and documented, not fixed: Shorts, m.youtube.com, live chat replays. youtube-nocookie is embed-only with no comments, so it's not needed.
21. Sorting by likes, date or replies **doesn't exist** in the extension, so it's not added (no new features).

### Lint
`node --check` passes on both JS files, and `manifest.json` parses. The project has no lint or build setup. `npx web-ext lint` is run as part of verification (see TESTING.md).

