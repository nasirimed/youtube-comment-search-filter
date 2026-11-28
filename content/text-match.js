// Text matching helpers for YouTube Comment Search & Filter.
//
// Matching is done on a "folded" copy of the text: lowercased, accents and
// Arabic diacritics removed, Arabic letter variants unified. Each folded
// character remembers where it came from, so a match can be turned back into a
// DOM Range for the CSS Custom Highlight API. Nothing here changes the page.
(function (global) {
    'use strict';

    // Combining marks (accents, Arabic tashkeel, emoji variation selectors) and tatweel.
    const STRIP = /[\p{M}ـ]/gu;
    // أ إ آ decompose to ا + a combining mark under NFKD, so STRIP already handles them.
    const LETTER_FOLDS = { 'ٱ': 'ا', 'ة': 'ه', 'ى': 'ي' };
    const LETTER_FOLD_RE = /[ٱةى]/g;
    const WHITESPACE = /\s/;

    const foldCache = new Map();

    function foldChar(ch) {
        const code = ch.charCodeAt(0);
        if (code < 0x80) {
            return WHITESPACE.test(ch) ? ' ' : ch.toLowerCase();
        }
        let folded = foldCache.get(ch);
        if (folded === undefined) {
            folded = WHITESPACE.test(ch) ? ' ' : ch
                .normalize('NFKD')
                .replace(STRIP, '')
                .replace(LETTER_FOLD_RE, c => LETTER_FOLDS[c])
                .toLowerCase();
            if (foldCache.size < 5000) foldCache.set(ch, folded);
        }
        return folded;
    }

    function foldText(text) {
        let out = '';
        for (const ch of text || '') out += foldChar(ch);
        return out;
    }

    function foldQuery(query) {
        return foldText(query).trim();
    }

    // Builds a searchable index of an element's text, including emoji images
    // (YouTube renders emoji as <img alt="😀">).
    function buildIndex(root) {
        const segments = [];
        const segIdx = [];
        const offsets = [];
        const lengths = [];
        let text = '';
        const walker = root.ownerDocument.createTreeWalker(
            root,
            NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
        );
        let node;
        while ((node = walker.nextNode())) {
            let source;
            if (node.nodeType === Node.TEXT_NODE) {
                source = node.data;
            } else if (node.tagName === 'IMG' && node.alt) {
                source = node.alt;
            } else {
                continue;
            }
            const seg = segments.push(node) - 1;
            let offset = 0;
            for (const ch of source) {
                const folded = foldChar(ch);
                for (let k = 0; k < folded.length; k++) {
                    segIdx.push(seg);
                    offsets.push(offset);
                    lengths.push(ch.length);
                }
                text += folded;
                offset += ch.length;
            }
        }
        return { root, raw: root.textContent, segments, segIdx, offsets, lengths, text };
    }

    // The element's text as shown, with emoji images written as their emoji.
    function readableText(root) {
        if (!root) return '';
        let text = '';
        const walker = root.ownerDocument.createTreeWalker(
            root,
            NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
        );
        let node;
        while ((node = walker.nextNode())) {
            if (node.nodeType === Node.TEXT_NODE) text += node.data;
            else if (node.tagName === 'IMG' && node.alt) text += node.alt;
        }
        return text.trim();
    }

    const indexCache = new WeakMap();

    // Returns a cached index, rebuilt when YouTube re-renders the element.
    function getIndex(root) {
        const cached = indexCache.get(root);
        if (cached && cached.raw === root.textContent &&
            cached.segments.every(n => n.isConnected && root.contains(n))) {
            return cached;
        }
        const index = buildIndex(root);
        indexCache.set(root, index);
        return index;
    }

    function makeRange(index, start, end) {
        const range = index.root.ownerDocument.createRange();
        const startNode = index.segments[index.segIdx[start]];
        const endNode = index.segments[index.segIdx[end]];
        if (startNode.nodeType === Node.TEXT_NODE) {
            range.setStart(startNode, index.offsets[start]);
        } else {
            range.setStartBefore(startNode);
        }
        if (endNode.nodeType === Node.TEXT_NODE) {
            range.setEnd(endNode, index.offsets[end] + index.lengths[end]);
        } else {
            range.setEndAfter(endNode);
        }
        return range;
    }

    // foldedQuery must come from foldQuery(). Returns [] when there's no match.
    function findRanges(index, foldedQuery) {
        const ranges = [];
        if (!foldedQuery) return ranges;
        let i = index.text.indexOf(foldedQuery);
        while (i !== -1) {
            ranges.push(makeRange(index, i, i + foldedQuery.length - 1));
            i = index.text.indexOf(foldedQuery, i + foldedQuery.length);
        }
        return ranges;
    }

    const ARABIC_INDIC = /[٠-٩]/g;
    const PERSIAN_DIGITS = /[۰-۹]/g;

    // Parses YouTube reply counts such as "985 replies", "1,234 replies",
    // "1.2K replies" or "١٢ ردًا". Returns 0 when no number is found.
    function parseCount(label) {
        if (!label) return 0;
        const text = label
            .replace(ARABIC_INDIC, d => String(d.charCodeAt(0) - 0x0660))
            .replace(PERSIAN_DIGITS, d => String(d.charCodeAt(0) - 0x06F0))
            .replace(/٬/g, ',')   // Arabic thousands separator
            .replace(/٫/g, '.');  // Arabic decimal separator
        const match = text.match(/(\d[\d.,   ]*)\s*([KkMm])?/);
        if (!match) return 0;
        let number = match[1].trim();
        const suffix = match[2];
        if (suffix) {
            number = parseFloat(number.replace(/[\s  ]/g, '').replace(',', '.'));
            number *= /m/i.test(suffix) ? 1e6 : 1e3;
        } else {
            number = parseInt(number.replace(/[.,\s  ]/g, ''), 10);
        }
        return Number.isFinite(number) ? Math.round(number) : 0;
    }

    global.YTCSText = { foldText, foldQuery, getIndex, findRanges, parseCount, readableText };
})(globalThis);
