// Unit tests for content/export.js. Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
require('../content/export.js');
const { COLUMNS, toCsv, csvFileName } = globalThis.YTCSExport;

const BOM = '﻿';

test('header row and BOM', () => {
    assert.equal(toCsv([]), `${BOM}${COLUMNS.join(',')}\r\n`);
});

test('plain values are written as is', () => {
    const csv = toCsv([{ type: 'comment', author: '@a', text: 'hello', likes: '4.8M', published: '6 years ago', replies: 985, link: 'https://x/y' }]);
    assert.equal(csv.split('\r\n')[1], "comment,'@a,hello,4.8M,6 years ago,985,https://x/y");
});

test('commas, quotes and newlines are quoted', () => {
    assert.ok(toCsv([{ text: 'a, "b"\nc' }], ['text']).includes('"a, ""b""\nc"'));
});

test('leading or trailing spaces are preserved by quoting', () => {
    assert.ok(toCsv([{ text: ' x ' }], ['text']).includes('" x "'));
});

test('formula injection is neutralized', () => {
    for (const bad of ['=HYPERLINK("http://evil")', '+1', '-2+3', '@SUM(A1)', '\tx']) {
        const out = toCsv([{ text: bad }], ['text']).slice(1).split('\r\n')[1];
        assert.ok(out.startsWith("'") || out.startsWith(`"'`), `${bad} → ${out}`);
    }
    // Normal handles that start with @ are prefixed too; that's expected and harmless.
    assert.ok(toCsv([{ author: '@SanDiegoZoo' }], ['author']).includes("'@SanDiegoZoo"));
});

test('missing values become empty cells', () => {
    assert.equal(toCsv([{ type: 'reply' }], ['type', 'likes', 'replies']).split('\r\n')[1], 'reply,,');
});

test('Arabic and emoji survive', () => {
    const csv = toCsv([{ text: 'مُحَمَّد 😂 café' }], ['text']);
    assert.ok(csv.includes('مُحَمَّد 😂 café'));
});

test('csvFileName', () => {
    assert.equal(csvFileName('jNQXAC9IVRw', 'zoo'), 'youtube-comments-jNQXAC9IVRw-zoo.csv');
    assert.equal(csvFileName('jNQXAC9IVRw', ''), 'youtube-comments-jNQXAC9IVRw.csv');
    assert.equal(csvFileName('abc', '  me at / the "zoo"?  '), 'youtube-comments-abc-me-at-the-zoo.csv');
    assert.equal(csvFileName('abc', 'محمد حماقي'), 'youtube-comments-abc-محمد-حماقي.csv');
    assert.equal(csvFileName(null, null), 'youtube-comments.csv');
    assert.equal(csvFileName('a<b>c', 'x'.repeat(100)).length, 'youtube-comments-abc-'.length + 40 + 4);
});
