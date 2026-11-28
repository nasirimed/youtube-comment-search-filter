// CSV export helpers for YouTube Comment Search & Filter.
// Pure functions: the content script collects rows from the page, this file
// turns them into a CSV file. Nothing is sent anywhere.
(function (global) {
    'use strict';

    const COLUMNS = ['type', 'author', 'text', 'likes', 'published', 'replies', 'link'];

    // Spreadsheet apps run cells that start with these as formulas.
    const FORMULA_START = /^[=+\-@\t\r]/;
    const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

    function cell(value) {
        let text = value === null || value === undefined ? '' : String(value);
        if (FORMULA_START.test(text)) text = `'${text}`;
        if (NEEDS_QUOTES.test(text)) text = `"${text.replace(/"/g, '""')}"`;
        return text;
    }

    // RFC 4180 CSV with CRLF line endings. The leading byte-order mark makes
    // Excel read the file as UTF-8, so Arabic and emoji display correctly.
    function toCsv(rows, columns = COLUMNS) {
        const lines = [columns.map(cell).join(',')];
        for (const row of rows) {
            lines.push(columns.map(column => cell(row[column])).join(','));
        }
        return '﻿' + lines.join('\r\n') + '\r\n';
    }

    // e.g. "youtube-comments-jNQXAC9IVRw-zoo.csv". Keeps non-Latin letters,
    // drops characters that aren't allowed in file names.
    function csvFileName(videoId, query) {
        const parts = ['youtube-comments'];
        const id = String(videoId || '').replace(/[^A-Za-z0-9_-]/g, '');
        if (id) parts.push(id);
        const q = String(query || '')
            .replace(/[\\/:*?"<>|\u0000-\u001F\u007F]/g, '')
            .trim()
            .replace(/\s+/g, '-')
            .slice(0, 40)
            .replace(/^[-.]+|[-.]+$/g, '');
        if (q) parts.push(q);
        return `${parts.join('-')}.csv`;
    }

    global.YTCSExport = { COLUMNS, toCsv, csvFileName };
})(globalThis);
