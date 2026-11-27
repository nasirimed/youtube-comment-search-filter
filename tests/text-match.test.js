// Unit tests for the pure helpers in content/text-match.js. Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
require('../content/text-match.js');
const { foldText, foldQuery, parseCount } = globalThis.YTCSText;

test('case-insensitive', () => {
    assert.equal(foldText('Hello WORLD'), 'hello world');
});

test('accents are ignored', () => {
    assert.ok(foldText('Café crème déjà').includes(foldQuery('cafe creme deja')));
    assert.equal(foldText('Ñandú'), 'nandu');
});

test('Arabic diacritics, tatweel and letter variants are folded', () => {
    assert.equal(foldText('مُحَمَّد'), 'محمد');
    assert.equal(foldText('جـــميل'), 'جميل');
    assert.equal(foldText('أحمد إسلام آمن'), 'احمد اسلام امن');
    assert.equal(foldText('مدرسة'), 'مدرسه');
    assert.equal(foldText('مستشفى'), 'مستشفي');
});

test('emoji survive, variation selectors are ignored', () => {
    assert.equal(foldText('I ❤️ it'), 'i ❤ it');
    assert.ok(foldText('so funny 😂😂').includes(foldQuery('😂')));
});

test('folding keeps one output unit per input unit for ASCII', () => {
    const s = 'Mixed Case 123 (test) [x] *y* \\z';
    assert.equal(foldText(s).length, s.length);
});

test('whitespace is unified', () => {
    assert.equal(foldText('a\nb c'), 'a b c');
});

test('special characters are matched literally', () => {
    for (const q of ['(', '[x]', '*y*', '\\z', '.*', '$1']) {
        assert.ok(foldText('a ( [x] *y* \\z .* $1').includes(foldQuery(q)), q);
    }
});

test('parseCount handles YouTube reply labels', () => {
    assert.equal(parseCount('985 replies'), 985);
    assert.equal(parseCount('10 replies'), 10);
    assert.equal(parseCount('1,234 replies'), 1234);
    assert.equal(parseCount('1.2K replies'), 1200);
    assert.equal(parseCount('1,2 K réponses'), 1200);
    assert.equal(parseCount('2M replies'), 2000000);
    assert.equal(parseCount('١٢ ردًا'), 12);
    assert.equal(parseCount('Replies'), 0);
    assert.equal(parseCount(''), 0);
    assert.equal(parseCount(undefined), 0);
});
