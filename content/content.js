// YouTube Comment Search & Filter — content script.
//
// Runs on every www.youtube.com page (YouTube is a single-page app, so a video
// can be opened without a page load) and only activates on /watch pages.
// Comments are read from the page's own DOM; nothing is fetched or sent.
(function () {
    'use strict';

    // Set to true to log what the extension is doing to the page's DevTools
    // console. Nothing is ever collected or sent anywhere.
    const DEBUG = false;
    const LOG_PREFIX = '[YT Comment Search]';
    const log = (...args) => { if (DEBUG) console.log(LOG_PREFIX, ...args); };
    const logError = (...args) => { if (DEBUG) console.error(LOG_PREFIX, ...args); };

    // Every YouTube selector lives here. Each entry is a list of fallbacks,
    // tried in order, so a YouTube change only needs an update in one place.
    const SELECTORS = {
        commentsSection: ['ytd-watch-flexy ytd-comments#comments', 'ytd-comments#comments'],
        header: ['ytd-comments-header-renderer'],
        thread: ['ytd-comment-thread-renderer'],
        mainComment: [
            ':scope > #comment-container > ytd-comment-view-model',
            ':scope > ytd-comment-view-model#comment',
            ':scope > #comment',
            'ytd-comment-view-model',
            'ytd-comment-renderer',
        ],
        reply: ['ytd-comment-view-model', 'ytd-comment-renderer'],
        commentText: ['yt-attributed-string#content-text', '#content-text'],
        author: ['#author-text', 'ytd-author-comment-badge-renderer #name', '#author-comment-badge'],
        replies: ['#replies'],
        moreRepliesLabel: ['#more-replies #text', '#more-replies'],
        commentsOffMessage: ['ytd-item-section-renderer ytd-message-renderer', 'ytd-message-renderer'],
        likes: ['#vote-count-middle'],
        published: ['#published-time-text'],
        permalink: ['#published-time-text a', 'a[href*="&lc="]'],
    };

    function qs(root, key) {
        if (!root) return null;
        for (const selector of SELECTORS[key]) {
            const el = root.querySelector(selector);
            if (el) return el;
        }
        return null;
    }

    function qsa(root, key) {
        if (!root) return [];
        for (const selector of SELECTORS[key]) {
            const els = root.querySelectorAll(selector);
            if (els.length) return Array.from(els);
        }
        return [];
    }

    const THREAD_SELECTOR = 'ytd-comment-thread-renderer';
    const HIGHLIGHT_NAME = 'yt-comment-search';
    const SECTION_WAIT_MS = 30000;
    const DEBOUNCE_MS = 300;
    const EXPORT_LABEL = 'Export CSV';
    const MSG_GENERIC_ERROR = 'Comment search hit a problem. Try reloading the page.';

    // YouTube wraps each reply in its own nested thread element inside #replies.
    // Filtering and export work on top-level threads and treat the rest as replies.
    function topThread(node) {
        let thread = node.closest(THREAD_SELECTOR);
        let outer = thread?.parentElement?.closest(THREAD_SELECTOR);
        while (outer) {
            thread = outer;
            outer = thread.parentElement?.closest(THREAD_SELECTOR);
        }
        return thread;
    }

    function isTopLevelThread(thread) {
        return !thread.parentElement?.closest(THREAD_SELECTOR);
    }

    function isWatchPage() {
        return location.pathname === '/watch';
    }

    function currentVideoId() {
        return new URLSearchParams(location.search).get('v');
    }

    class YouTubeCommentSearch {
        constructor() {
            this.highlight = (typeof Highlight === 'function' && CSS.highlights) ? new Highlight() : null;
            if (this.highlight) CSS.highlights.set(HIGHLIGHT_NAME, this.highlight);
            this.ui = null;
            this.reset();
        }

        reset() {
            this.videoId = null;
            this.commentSection = null;
            this.sectionObserver = null;
            this.commentsObserver = null;
            this.waitTimer = null;
            this.searchTimeout = null;
            this.frame = null;
            this.query = '';               // folded query; '' means not searching
            this.pendingThreads = new Set();
            this.fullRefilter = false;
            this.threadStats = new Map();  // thread -> { visible, matched, hiddenReplies, ranges }
            this.hiddenElements = new Set();
        }

        // Called on every YouTube navigation that lands on /watch.
        start() {
            const videoId = currentVideoId();
            if (this.videoId === videoId && this.commentSection?.isConnected) return;
            this.stop();
            this.videoId = videoId;
            log('Starting for video', videoId);
            this.waitForCommentsSection();
        }

        // Undoes everything: observers, timers, hidden comments, highlights, UI.
        stop() {
            if (!this.videoId && !this.ui) return;
            log('Stopping for video', this.videoId);
            this.sectionObserver?.disconnect();
            this.commentsObserver?.disconnect();
            clearTimeout(this.waitTimer);
            clearTimeout(this.searchTimeout);
            clearTimeout(this.exportLabelTimer);
            if (this.frame) cancelAnimationFrame(this.frame);
            this.hiddenElements.forEach(el => el.style.removeProperty('display'));
            this.highlight?.clear();
            if (this.ui) {
                this.ui.container.remove();
                this.ui = null;
            }
            this.reset();
        }

        // <ytd-comments> is part of the watch layout and appears quickly; its
        // contents only load once the user scrolls down.
        waitForCommentsSection() {
            const found = () => {
                const section = qs(document, 'commentsSection');
                if (!section) return false;
                this.sectionObserver?.disconnect();
                this.sectionObserver = null;
                clearTimeout(this.waitTimer);
                this.attach(section);
                return true;
            };
            if (found()) return;
            this.sectionObserver = new MutationObserver(this.guard(() => { found(); }));
            this.sectionObserver.observe(document.documentElement, { childList: true, subtree: true });
            this.waitTimer = setTimeout(() => {
                this.sectionObserver?.disconnect();
                log('No comments section on this page');
            }, SECTION_WAIT_MS);
        }

        attach(section) {
            this.commentSection = section;
            this.commentsObserver = new MutationObserver(this.guard(mutations => this.onMutations(mutations)));
            this.commentsObserver.observe(section, { childList: true, subtree: true });
            this.ensureUI();
        }

        onMutations(mutations) {
            this.ensureUI();
            if (!this.query) return;
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== Node.ELEMENT_NODE) continue;
                    // A thread, or a reply or other part added inside one.
                    const thread = topThread(node);
                    if (thread) {
                        this.pendingThreads.add(thread);
                        continue;
                    }
                    // A container holding new threads.
                    if (node.firstElementChild) {
                        node.querySelectorAll(THREAD_SELECTOR).forEach(t => {
                            if (isTopLevelThread(t)) this.pendingThreads.add(t);
                        });
                    }
                }
            }
            if (this.pendingThreads.size) this.scheduleFilter();
        }

        // Puts the search box under the comments header, and puts it back if
        // YouTube re-rendered the header and dropped it.
        ensureUI() {
            if (this.ui?.container.isConnected) return;
            const header = qs(this.commentSection, 'header');
            if (!header || !header.parentNode) return;
            if (!this.ui) this.ui = this.createUI();
            header.parentNode.insertBefore(this.ui.container, header.nextSibling);
            log('Search UI injected');
            if (this.query) this.scheduleFilter(true);
        }

        createUI() {
            const container = document.createElement('div');
            container.className = 'yt-comment-search-container';

            const form = document.createElement('div');
            form.className = 'yt-comment-search-form';

            const input = document.createElement('input');
            input.type = 'text';
            input.placeholder = 'Search comments...';
            input.className = 'yt-comment-search-input';

            const exportButton = document.createElement('button');
            exportButton.type = 'button';
            exportButton.className = 'yt-comment-export-button';
            exportButton.textContent = EXPORT_LABEL;
            exportButton.title = 'Exports the comments loaded on the page (only matches while searching). Scroll to load more.';

            form.append(input, exportButton);

            const counter = document.createElement('div');
            counter.className = 'yt-comment-results-counter';
            counter.style.display = 'none';

            const noResults = document.createElement('div');
            noResults.className = 'yt-comment-no-results';
            noResults.textContent = 'No comments found matching your search.';
            noResults.style.display = 'none';

            const error = document.createElement('div');
            error.className = 'yt-comment-error';
            error.style.display = 'none';

            container.append(form, counter, noResults, error);

            input.addEventListener('input', this.guard(() => {
                clearTimeout(this.searchTimeout);
                this.searchTimeout = setTimeout(this.guard(() => this.setQuery(input.value)), DEBOUNCE_MS);
            }));
            input.addEventListener('keydown', this.guard(e => {
                // Keep YouTube's keyboard shortcuts from reacting while typing.
                e.stopPropagation();
                if (e.key === 'Enter') {
                    clearTimeout(this.searchTimeout);
                    this.setQuery(input.value);
                }
            }));

            exportButton.addEventListener('click', this.guard(() => this.exportCsv()));

            return { container, input, exportButton, counter, noResults, error };
        }

        setQuery(raw) {
            const query = YTCSText.foldQuery(raw);
            if (query === this.query) return;
            this.query = query;
            if (!query) {
                this.clearFilter();
                return;
            }
            this.scheduleFilter(true);
        }

        scheduleFilter(full = false) {
            if (full) this.fullRefilter = true;
            if (this.frame) return;
            this.frame = requestAnimationFrame(this.guard(() => {
                this.frame = null;
                this.runFilter();
            }));
        }

        runFilter() {
            if (!this.query || !this.ui) return;
            const ui = this.ui;
            ui.error.style.display = 'none';

            let threads;
            if (this.fullRefilter) {
                this.fullRefilter = false;
                this.pendingThreads.clear();
                this.threadStats.clear();
                this.highlight?.clear();
                threads = this.topLevelThreads();
            } else {
                threads = Array.from(this.pendingThreads);
                this.pendingThreads.clear();
            }

            threads.forEach(thread => {
                if (thread.isConnected) this.filterThread(thread);
            });

            // Totals across every thread seen so far; forget threads YouTube removed.
            let visibleThreads = 0;
            let matched = 0;
            let hiddenReplies = 0;
            for (const [thread, stats] of this.threadStats) {
                if (!thread.isConnected) {
                    this.removeRanges(stats.ranges);
                    this.threadStats.delete(thread);
                    this.hiddenElements.delete(thread);
                    continue;
                }
                if (stats.visible) visibleThreads++;
                matched += stats.matched;
                hiddenReplies += stats.hiddenReplies;
            }

            if (this.threadStats.size === 0) {
                ui.counter.style.display = 'none';
                ui.noResults.style.display = 'none';
                this.showError(qs(this.commentSection, 'commentsOffMessage')
                    ? 'Comments are turned off for this video.'
                    : 'No comments found. Try scrolling down to load comments.');
                return;
            }

            if (visibleThreads === 0) {
                ui.noResults.textContent = hiddenReplies > 0
                    ? `No visible comments found matching your search. There are ${hiddenReplies} hidden replies that might contain matches.`
                    : 'No comments found matching your search.';
                ui.noResults.style.display = 'block';
                ui.counter.style.display = 'none';
            } else {
                ui.noResults.style.display = 'none';
                ui.counter.textContent = `Found ${matched} matching comment${matched !== 1 ? 's' : ''}${
                    hiddenReplies > 0 ? ` (${hiddenReplies} hidden replies not searched)` : ''
                }`;
                ui.counter.style.display = 'block';
            }
            log('Filtered', threads.length, 'threads', { matched, visibleThreads, hiddenReplies });
        }

        filterThread(thread) {
            this.removeRanges(this.threadStats.get(thread)?.ranges);
            const ranges = [];

            const mainComment = qs(thread, 'mainComment');
            const mainMatches = this.commentMatches(mainComment, ranges);
            let matched = mainMatches ? 1 : 0;
            let hiddenReplies = 0;
            let anyReplyMatches = false;

            const replies = qsa(qs(thread, 'replies'), 'reply').filter(r => r !== mainComment);
            if (replies.length) {
                replies.forEach(reply => {
                    const replyMatches = this.commentMatches(reply, ranges);
                    this.setHidden(reply, !replyMatches);
                    if (replyMatches) {
                        matched++;
                        anyReplyMatches = true;
                    }
                });
            } else {
                hiddenReplies = YTCSText.parseCount(qs(thread, 'moreRepliesLabel')?.textContent);
            }

            const visible = mainMatches || anyReplyMatches;
            this.setHidden(thread, !visible);
            if (this.highlight) ranges.forEach(range => this.highlight.add(range));
            this.threadStats.set(thread, { visible, matched, hiddenReplies, ranges });
        }

        // Matches comment text (including emoji) or the author's name.
        commentMatches(comment, ranges) {
            if (!comment) return false;
            const text = qs(comment, 'commentText');
            if (text) {
                const found = YTCSText.findRanges(YTCSText.getIndex(text), this.query);
                if (found.length) {
                    ranges.push(...found);
                    return true;
                }
            }
            const author = qs(comment, 'author');
            return !!author && YTCSText.foldText(author.textContent).includes(this.query);
        }

        topLevelThreads() {
            return qsa(this.commentSection, 'thread').filter(isTopLevelThread);
        }

        // Saves the loaded comments (only the matching ones while searching) as CSV.
        exportCsv() {
            const ui = this.ui;
            // Apply a query that is still waiting for the typing delay.
            clearTimeout(this.searchTimeout);
            this.setQuery(ui.input.value);
            if (this.frame) {
                cancelAnimationFrame(this.frame);
                this.frame = null;
                this.runFilter();
            }

            const rows = this.collectRows();
            if (!rows.length) {
                this.showError(this.topLevelThreads().length
                    ? 'No matching comments to export.'
                    : 'No comments loaded yet. Scroll down first.');
                return;
            }
            ui.error.style.display = 'none';

            const csv = YTCSExport.toCsv(rows);
            const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = YTCSExport.csvFileName(this.videoId, ui.input.value);
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10000);

            ui.exportButton.textContent = `Exported ${rows.length} \u2713`;
            clearTimeout(this.exportLabelTimer);
            this.exportLabelTimer = setTimeout(() => {
                if (this.ui) this.ui.exportButton.textContent = EXPORT_LABEL;
            }, 2500);
            log('Exported', rows.length, 'comments');
        }

        collectRows() {
            const rows = [];
            const searching = !!this.query;
            for (const thread of this.topLevelThreads()) {
                if (searching && this.hiddenElements.has(thread)) continue;
                const main = qs(thread, 'mainComment');
                if (main && (!searching || this.commentMatches(main, []))) {
                    rows.push(this.rowFor(main, 'comment',
                        YTCSText.parseCount(qs(thread, 'moreRepliesLabel')?.textContent)));
                }
                for (const reply of qsa(qs(thread, 'replies'), 'reply')) {
                    if (reply === main || (searching && this.hiddenElements.has(reply))) continue;
                    if (searching && !this.commentMatches(reply, [])) continue;
                    rows.push(this.rowFor(reply, 'reply', ''));
                }
            }
            return rows;
        }

        rowFor(comment, type, replies) {
            const href = qs(comment, 'permalink')?.getAttribute('href');
            return {
                type,
                author: qs(comment, 'author')?.textContent.trim() || '',
                text: YTCSText.readableText(qs(comment, 'commentText')),
                likes: qs(comment, 'likes')?.textContent.trim() || '0',
                published: qs(comment, 'published')?.textContent.trim() || '',
                replies,
                link: href ? new URL(href, location.origin).href : '',
            };
        }

        removeRanges(ranges) {
            if (this.highlight && ranges) ranges.forEach(range => this.highlight.delete(range));
        }

        setHidden(el, hidden) {
            if (hidden) {
                if (!this.hiddenElements.has(el)) {
                    el.style.setProperty('display', 'none', 'important');
                    this.hiddenElements.add(el);
                }
            } else if (this.hiddenElements.has(el)) {
                el.style.removeProperty('display');
                this.hiddenElements.delete(el);
            }
        }

        clearFilter() {
            this.hiddenElements.forEach(el => el.style.removeProperty('display'));
            this.hiddenElements.clear();
            this.threadStats.clear();
            this.pendingThreads.clear();
            this.fullRefilter = false;
            this.highlight?.clear();
            if (this.ui) {
                this.ui.noResults.style.display = 'none';
                this.ui.counter.style.display = 'none';
                this.ui.error.style.display = 'none';
            }
        }

        showError(message) {
            if (!this.ui) return;
            this.ui.error.textContent = message;
            this.ui.error.style.display = 'block';
            this.ui.noResults.style.display = 'none';
        }

        // Wraps callbacks so a failure shows a message instead of silently
        // leaving a search box that does nothing.
        guard(fn) {
            return (...args) => {
                try {
                    return fn(...args);
                } catch (err) {
                    logError(err);
                    this.showError(MSG_GENERIC_ERROR);
                }
            };
        }
    }

    const app = new YouTubeCommentSearch();

    function onNavigate() {
        if (isWatchPage()) {
            app.start();
        } else {
            app.stop();
        }
    }

    // yt-navigate-finish fires after every in-app navigation; the direct call
    // covers a full page load where it fired before this script ran.
    document.addEventListener('yt-navigate-finish', app.guard(onNavigate));
    app.guard(onNavigate)();
})();
