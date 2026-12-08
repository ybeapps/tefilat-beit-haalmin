/* Regression tests for the composition engine. Zero dependencies:
   node tools/test-compose.js
   Covers the duplicate-letter bug found 2026-12-08 (חיים lost a י),
   final-letter normalization, the Hebrew date, compose for man/woman,
   and that the .docx export is a real ZIP. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = {};
vm.createContext(ctx);
for (const f of ['data/booklet.js', 'data/psalms.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const data = { BOOKLET: ctx.BOOKLET, PSALMS: ctx.PSALMS };
const app = require(path.join(root, 'app.js'));

// Letters: repeats kept, final forms normalized, nikud/spaces ignored.
assert.deepStrictEqual(app.nameLetters('חיים'), ['ח', 'י', 'י', 'מ']);
assert.deepStrictEqual(app.nameLetters('אברהם'), ['א', 'ב', 'ר', 'ה', 'מ']);
assert.deepStrictEqual(app.nameLetters('חַיִּים'), ['ח', 'י', 'י', 'מ']);
assert.deepStrictEqual(app.nameLetters(''), []);
assert.deepStrictEqual(app.nameLetters(null), []);

// Hebrew date from the date picker.
assert.strictEqual(app.hebrewDate('2014-04-10'), 'י\' ניסן תשע"ד');
assert.strictEqual(app.hebrewDate(''), '');
assert.strictEqual(app.hebrewDate('not-a-date'), '');

// Compose: 13 blocks for both genders; duplicate letters appear twice
// in both Psalm 119 and the mishnayot.
for (const gender of ['m', 'f']) {
  const state = { people: [{ name: 'חיים', mother: 'רחל', gender, deathDate: '2014-04-10' }] };
  const result = app.compose(state, data);
  assert.strictEqual(result.blocks.length, 13, gender + ': block count');
  const psalm = result.blocks.find((b) => b.id === 'psalm119-name');
  assert.deepStrictEqual(
    psalm.segments.filter((s) => s.heading).map((s) => s.text),
    ['אות ח\'', 'אות י\'', 'אות י\'', 'אות מ\''], gender + ': psalm 119 letters');
  const mishnayot = result.blocks.find((b) => b.id === 'mishnayot-name');
  const headings = mishnayot.segments.filter((s) => s.heading).map((s) => s.text);
  assert.strictEqual(headings.length, 4, gender + ': mishnayot count');
  assert.strictEqual(headings.filter((h) => h.startsWith('י\'')).length, 2,
    gender + ': mishnayot duplicate י');
  const allText = result.blocks.flatMap((b) => b.segments.map((s) => s.text)).join('\n');
  assert.ok(!allText.includes('{{'), gender + ': no unfilled placeholders');
  assert.ok(allText.includes('חיים'), gender + ': name filled in');
}

// Empty name: placeholder guidance instead of letter sections.
const empty = app.compose(app.defaultState(), data);
assert.strictEqual(empty.blocks.length, 13, 'empty: block count');
assert.ok(empty.blocks.find((b) => b.id === 'psalm119-name').segments[0].text.includes('יש למלא'));

// Word export: a real ZIP (PK header) with the name inside.
const state = { people: [{ name: 'חיים', mother: 'רחל', gender: 'm', deathDate: '' }] };
const docx = app.buildDocx(state, data);
assert.strictEqual(String.fromCharCode(docx[0], docx[1]), 'PK', 'docx is a ZIP');
assert.ok(Buffer.from(docx).includes(Buffer.from('חיים', 'utf8')), 'docx contains the name');
assert.strictEqual(app.wordFileName(state), 'תפילת-בית-העלמין-חיים.docx');

console.log('OK — all compose tests passed');
